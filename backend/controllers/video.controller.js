import { asyncHandler } from "../utils/asyncHandler.js";
import { supabase } from "../db/supabaseDB.js";
import { extractAudioFile } from "../business-logic/extract-audio.logic.js";
import { transcriptAudio } from "../business-logic/audio-transcription.logic.js";
import { textSplitter } from "../business-logic/text-chunking.logic.js";
import { convertToVectorEmbeddings } from "../business-logic/convert-to-vector-embeddings.logic.js";
import fs from 'fs';

export const generateAndSendID = asyncHandler(async(req,res)=>{
   const userID = req.user.id;
   console.log(`User: ${userID}`)

   const {data,error} = await supabase.from('Videos')
   .insert({
      user: userID
   })
   .select()
   .single()
   
   console.log(data);

   if(error) {
     return res.status(500).json({
        success: false,
        message: `Error in fetching video: ${error}`
     })
   }
   
   res.status(200).json({
      success: true,
      message: 'VideoID generated successfully',
      videoId: data.id
   })
})

export const processVideo = asyncHandler(async(req,res)=>{
   const videoId = req.params.videoId;
   const userId = req.user.id;
   
   //Check if the video actually belongs to the user
   const {data,error} = await supabase.from('Videos')
   .select('*')
   .eq('id',videoId)
   .single()

   if(error) {
     return res.status(500).json({
        success: false,
        message: `Failed to fetch video data:${JSON.stringify(error)}`
     })
   }

   console.log(`${data.user}  ${userId}`);

   if(data.user !== userId) {
     return res.status(404).json({
        success: false,
        message: `Unauthorized access to the video`
     })
   }

   //Fetch the video and start processing it
   const videoPath = req.file.path;
   const audioPath = `uploads/outputs/uploaded_file-${videoId}.mp3`
   
   try{
     console.time('total')

     console.time('ffmpeg')
if (req.file.mimetype?.startsWith('audio/')) {
  // Browser already extracted the audio, so skip re-encoding
  fs.renameSync(videoPath, audioPath)
} else {
  // Original video uploaded (browser extraction failed)
  await extractAudioFile(videoPath,audioPath)
}
console.timeEnd('ffmpeg')

     const audioStats = fs.statSync(audioPath)
     console.log(`Extracted audio size: ${audioStats.size} bytes`)
     if (audioStats.size < 1000) {
     throw new Error("Extracted audio is empty or too small — this video likely has no audio track, or the file is corrupted.")
     }
     
     console.time('whisper')
     const transcription = await transcriptAudio(audioPath); //Convert audio file to text
     console.timeEnd('whisper')

     console.log(`transcription: ${transcription}`)
     
     console.time('langchain')
     const chunkedText = await textSplitter(transcription); //Chunk the text
     console.timeEnd('langchain')

     console.log(`chunkedText: ${chunkedText}`)
     
     // remove JSON.stringify — use the array directly
     console.time('embedding')
     const embeddingResults = await convertToVectorEmbeddings(chunkedText);
     console.timeEnd('embedding')

     console.timeEnd('total')
     const rows = chunkedText.map((chunk, i) => ({
      body: chunk,
      embedding: embeddingResults[i].embedding,
      video: videoId
   }));

   const { error: insertError } = await supabase.from('Documents').insert(rows);
   if (insertError) {
      return res.status(500).json({ success: false, message: `Failed to store embeddings: ${JSON.stringify(insertError)}` });
   }
   }
   catch(error){
       return res.status(500).json({
         success: false,
         message: `Failed to process the video file: ${error.message} and raw json${JSON.stringify(error)}`
       })
   }
   finally {
     if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath);
     if (fs.existsSync(audioPath)) fs.unlinkSync(audioPath);
   }
   
   res.status(200).json({
      success: true,
      message: 'Successfully processed the video and stored its vector embeddings'
   })
})


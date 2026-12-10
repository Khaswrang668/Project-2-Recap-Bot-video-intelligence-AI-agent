import { groqAudioClient } from '../utils/openaiClient.js';
import fs from 'fs';

export const transcriptAudio = async (filepath) => {
  try {
    const transcription = await groqAudioClient.audio.transcriptions.create({
      file: fs.createReadStream(filepath),
      model: 'whisper-large-v3-turbo',
    });

    return transcription.text;
  } catch (error) {
    console.error(`Error in transcription: ${error.message}`);
    throw error;
  }
};
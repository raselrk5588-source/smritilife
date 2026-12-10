import express, { Request, Response } from 'express';
import mongoose from 'mongoose';
import VoiceCallAudio from '../models/VoiceCallAudio';

const router = express.Router();

// Public MP3/WAV stream endpoint so AwajDigital (/broadcasts/direct) and Admin <audio> player can fetch clips
router.get('/clip/:clipParam', async (req: Request, res: Response) => {
  try {
    const rawParam = String(req.params.clipParam || '').trim();
    const clipId = rawParam.replace(/\.(?:mp3|wav|ogg|m4a)$/i, '');

    if (!mongoose.Types.ObjectId.isValid(clipId)) {
      return res.status(400).json({ success: false, message: 'Invalid audio clip ID' });
    }

    const doc = await VoiceCallAudio.findById(clipId)
      .select('audioBase64 mimeType fileSizeBytes title')
      .lean();

    if (!doc || !doc.audioBase64) {
      return res.status(404).json({ success: false, message: 'Audio clip not found' });
    }

    const audioBuffer = Buffer.from(doc.audioBase64, 'base64');
    res.setHeader('Content-Type', doc.mimeType || 'audio/mpeg');
    res.setHeader('Content-Length', audioBuffer.length);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.setHeader('Content-Disposition', `inline; filename="${clipId}.mp3"`);
    return res.send(audioBuffer);
  } catch (err: any) {
    console.error('[VoiceAudioRoute] Stream error:', err?.message || err);
    return res.status(500).json({ success: false, message: 'Failed to stream audio clip' });
  }
});

export default router;

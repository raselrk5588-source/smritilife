import mongoose, { Schema, Document } from 'mongoose';

export type VoiceCallCategory = 'wakeup' | 'sehri' | 'meeting' | 'medicine' | 'sos' | 'general' | 'custom';

export interface IVoiceCallAudio extends Document {
  title: string;
  callCategory: VoiceCallCategory;
  scriptText: string;
  voiceName: string;
  sourceType: 'edge-tts' | 'upload';
  audioBase64: string;
  mimeType: string;
  fileSizeBytes: number;
  engine: string;
  isActiveForCategory: boolean;
  isDynamicTemp: boolean;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const VoiceCallAudioSchema: Schema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    callCategory: {
      type: String,
      enum: ['wakeup', 'sehri', 'meeting', 'medicine', 'sos', 'general', 'custom'],
      default: 'general',
      index: true
    },
    scriptText: { type: String, default: '' },
    voiceName: { type: String, default: 'bn-BD-NabanitaNeural' },
    sourceType: { type: String, enum: ['edge-tts', 'upload'], default: 'edge-tts' },
    audioBase64: { type: String, required: true },
    mimeType: { type: String, default: 'audio/mpeg' },
    fileSizeBytes: { type: Number, default: 0 },
    engine: { type: String, default: 'edge-neural' },
    isActiveForCategory: { type: Boolean, default: false, index: true },
    isDynamicTemp: { type: Boolean, default: false, index: true },
    expiresAt: { type: Date }
  },
  { timestamps: true }
);

// Auto-expire short-lived dynamic Edge-TTS clips stored for outbound AwajDirect calls
VoiceCallAudioSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model<IVoiceCallAudio>('VoiceCallAudio', VoiceCallAudioSchema);

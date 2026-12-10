import mongoose, { Schema, Document } from 'mongoose';

export interface ISystemSettings extends Document {
  openaiApiKey: string;
  geminiApiKey: string;
  whatsappApiToken: string;
  twilioAccountSid: string;
  twilioPhoneNumber: string;
  smsGatewayKey: string;
  freeUserReminderLimit: number;
  proUserReminderLimit: number;
  bdappsApiKey?: string;
  bdappsApiSecret?: string;
  bdappsRedirectUrl?: string;
  subscriptionFee?: number;
  isTrialEnabled?: boolean;
  trialDays?: number;
  isMaintenanceMode?: boolean;
  maintenanceTitle?: string;
  maintenanceMessage?: string;
  maintenanceEstimatedTime?: string;
  maintenanceAllowedIps?: string[];
  facebookAppId?: string;
  facebookAppSecret?: string;
  voiceCallMode?: 'edge_dynamic' | 'admin_static_only' | 'awaj_direct_tts';
}

const SystemSettingsSchema: Schema = new Schema(
  {
    openaiApiKey: { type: String, default: '' },
    geminiApiKey: { type: String, default: '' },
    whatsappApiToken: { type: String, default: '' },
    twilioAccountSid: { type: String, default: '' },
    twilioPhoneNumber: { type: String, default: 'whatsapp:+14155238886' },
    smsGatewayKey: { type: String, default: '' },
    freeUserReminderLimit: { type: Number, default: 5 },
    proUserReminderLimit: { type: Number, default: 100 },
    bdappsApiKey: { type: String, default: '' },
    bdappsApiSecret: { type: String, default: '' },
    bdappsRedirectUrl: { type: String, default: '' },
    subscriptionFee: { type: Number, default: 190 },
    isTrialEnabled: { type: Boolean, default: true },
    trialDays: { type: Number, default: 3 },
    isMaintenanceMode: { type: Boolean, default: false },
    maintenanceTitle: { type: String, default: 'SmritiLive • সিস্টেম আপডেট চলছে' },
    maintenanceMessage: { type: String, default: 'SmritiLive-কে আরও দ্রুত ও উন্নত করতে বর্তমানে সিস্টেম আপগ্রেডের কাজ চলছে। খুব শীঘ্রই আমরা আবার পুরোদমে ফিরে আসছি। আপনার সাময়িক অসুবিধার জন্য আন্তরিকভাবে দুঃখিত।' },
    maintenanceEstimatedTime: { type: String, default: '১৫-২০ মিনিট' },
    maintenanceAllowedIps: { type: [String], default: [] },
    facebookAppId: { type: String, default: '' },
    facebookAppSecret: { type: String, default: '' },
    voiceCallMode: {
      type: String,
      enum: ['edge_dynamic', 'admin_static_only', 'awaj_direct_tts'],
      default: 'edge_dynamic'
    },
  },
  { timestamps: true }
);

export default mongoose.model<ISystemSettings>('SystemSettings', SystemSettingsSchema);

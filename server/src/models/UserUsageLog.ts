import mongoose, { Schema, Document } from 'mongoose';

export interface IUserUsageMessage {
  text: string;
  at: Date;
}

export interface IUserUsageLog extends Document {
  userId: mongoose.Types.ObjectId;
  dateStr: string; // YYYY-MM-DD in Asia/Dhaka
  whatsappCount: number;
  webCount: number;
  lastWhatsAppAt?: Date;
  lastWebAt?: Date;
  recentMessages: IUserUsageMessage[];
  createdAt: Date;
  updatedAt: Date;
}

const UserUsageLogSchema: Schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    dateStr: { type: String, required: true, index: true },
    whatsappCount: { type: Number, default: 0 },
    webCount: { type: Number, default: 0 },
    lastWhatsAppAt: { type: Date },
    lastWebAt: { type: Date },
    recentMessages: [
      {
        text: { type: String },
        at: { type: Date, default: Date.now }
      }
    ]
  },
  { timestamps: true }
);

UserUsageLogSchema.index({ userId: 1, dateStr: -1 }, { unique: true });

export default mongoose.model<IUserUsageLog>('UserUsageLog', UserUsageLogSchema);

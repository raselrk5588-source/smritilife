import mongoose, { Schema, Document } from 'mongoose';

export type InvestmentCategory =
  | 'business'
  | 'stock'
  | 'property'
  | 'savings'
  | 'partnership'
  | 'crypto'
  | 'other';

export interface IInvestmentTransaction {
  date: Date;
  amount: number;
  type: 'invest' | 'return';
  note?: string;
}

export interface IInvestment extends Document {
  userId: mongoose.Types.ObjectId;
  title: string;
  category: InvestmentCategory;
  investedAmount: number;
  receivedAmount: number;
  status: 'active' | 'closed';
  startDate: Date;
  notes?: string;
  transactions: IInvestmentTransaction[];
  createdAt: Date;
  updatedAt: Date;
}

const InvestmentTransactionSchema = new Schema(
  {
    date: { type: Date, default: Date.now },
    amount: { type: Number, required: true, min: 0 },
    type: { type: String, enum: ['invest', 'return'], required: true },
    note: { type: String, trim: true }
  },
  { _id: true }
);

const InvestmentSchema: Schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: ['business', 'stock', 'property', 'savings', 'partnership', 'crypto', 'other'],
      default: 'business'
    },
    investedAmount: { type: Number, required: true, min: 0 },
    receivedAmount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['active', 'closed'], default: 'active' },
    startDate: { type: Date, default: Date.now },
    notes: { type: String, trim: true },
    transactions: { type: [InvestmentTransactionSchema], default: [] }
  },
  { timestamps: true }
);

InvestmentSchema.index({ userId: 1, status: 1, updatedAt: -1 });

export default mongoose.model<IInvestment>('Investment', InvestmentSchema);

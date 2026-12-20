import express, { Request, Response } from 'express';
import mongoose from 'mongoose';
import Investment from '../models/Investment';
import {
  enrichInvestment,
  getInvestmentSummary,
  recordInvestment,
  recordInvestmentReturn,
  recordInvestmentTopUp,
  INVESTMENT_CATEGORIES
} from '../services/investmentService';

const router = express.Router();

// GET /api/investments - List investments with optional filters
router.get('/', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const { status, category, search } = req.query;

    const query: any = { userId };
    if (status && status !== 'all') {
      query.status = status;
    }
    if (category && category !== 'all') {
      query.category = category;
    }
    if (search && typeof search === 'string' && search.trim()) {
      const rx = new RegExp(search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.$or = [{ title: rx }, { notes: rx }];
    }

    const docs = await Investment.find(query).sort({ status: 1, updatedAt: -1 });
    const investments = docs.map(enrichInvestment);

    res.json({ success: true, investments, categories: INVESTMENT_CATEGORIES });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/investments/summary - Portfolio summary
router.get('/summary', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const summary = await getInvestmentSummary(userId);
    res.json({ success: true, summary, categories: INVESTMENT_CATEGORIES });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/investments - Create new investment (or top-up matching active title if addToExisting=true)
router.post('/', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const { title, amount, investedAmount, receivedAmount, category, startDate, notes, addToExisting } = req.body;

    const numAmount = parseFloat(String(amount ?? investedAmount ?? ''));
    if (!title || typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ success: false, message: 'Investment title is required' });
    }
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Invested amount must be greater than 0' });
    }

    const initialReceived = receivedAmount !== undefined && receivedAmount !== '' ? parseFloat(String(receivedAmount)) : 0;
    const { investment, isTopUp } = await recordInvestment(userId, title.trim(), numAmount, {
      category,
      notes: typeof notes === 'string' ? notes.trim() : undefined,
      startDate: startDate ? new Date(startDate) : undefined,
      initialReceived: !isNaN(initialReceived) && initialReceived > 0 ? initialReceived : 0,
      addToExisting: Boolean(addToExisting)
    });

    res.status(isTopUp ? 200 : 201).json({
      success: true,
      isTopUp,
      investment: enrichInvestment(investment)
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/investments/:id/transaction - Record a return/profit or additional invest transaction
router.post('/:id/transaction', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const id = String(req.params.id);
    const { type, amount, note } = req.body;

    if (!['return', 'invest'].includes(type)) {
      return res.status(400).json({ success: false, message: "Type must be either 'return' or 'invest'" });
    }

    const numAmount = parseFloat(String(amount ?? ''));
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Amount must be greater than 0' });
    }

    const updated =
      type === 'return'
        ? await recordInvestmentReturn(userId, id, numAmount, note)
        : await recordInvestmentTopUp(userId, id, numAmount, note);

    if (!updated) {
      return res.status(404).json({ success: false, message: 'Investment not found' });
    }

    res.json({ success: true, investment: enrichInvestment(updated) });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/investments/:id - Update investment details
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid investment ID' });
    }

    const investment = await Investment.findOne({ _id: id, userId });
    if (!investment) {
      return res.status(404).json({ success: false, message: 'Investment not found' });
    }

    const { title, category, investedAmount, receivedAmount, status, startDate, notes } = req.body;
    if (typeof title === 'string' && title.trim()) investment.title = title.trim();
    if (typeof category === 'string' && category.trim()) investment.category = category.trim() as any;
    if (investedAmount !== undefined) {
      const n = parseFloat(String(investedAmount));
      if (!isNaN(n) && n >= 0) investment.investedAmount = n;
    }
    if (receivedAmount !== undefined) {
      const n = parseFloat(String(receivedAmount));
      if (!isNaN(n) && n >= 0) investment.receivedAmount = n;
    }
    if (status === 'active' || status === 'closed') investment.status = status;
    if (startDate) investment.startDate = new Date(startDate);
    if (notes !== undefined) investment.notes = typeof notes === 'string' ? notes.trim() : '';

    await investment.save();
    res.json({ success: true, investment: enrichInvestment(investment) });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// DELETE /api/investments/:id - Delete investment
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const id = String(req.params.id);
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid investment ID' });
    }

    const deleted = await Investment.findOneAndDelete({ _id: id, userId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Investment not found' });
    }

    res.json({ success: true, message: 'Investment deleted successfully' });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;

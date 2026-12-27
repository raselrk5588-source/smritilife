import express, { Request, Response } from 'express';
import Expense from '../models/Expense';
import User from '../models/User';
import {
  recordExpense,
  recordIncome,
  getExpenseSummary,
  getIncomeSummary,
  getUserBudgetStatus,
  detectExpenseCategory,
  getExpenseCategoryById,
  detectIncomeCategory,
  getIncomeCategoryById,
  EXPENSE_ONLY_FILTER,
  INCOME_ONLY_FILTER
} from '../services/expenseService';

const router = express.Router();

// GET /api/expenses - List expenses with optional pagination & filtering
router.get('/', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const { category, month, year, entryType, limit = 500, page = 1 } = req.query;

    const query: any = { userId };
    if (entryType === 'income') {
      Object.assign(query, INCOME_ONLY_FILTER);
    } else if (entryType === 'expense') {
      Object.assign(query, EXPENSE_ONLY_FILTER);
    }
    if (category && category !== 'all') {
      query.category = category;
    }

    if (month && year) {
      const m = parseInt(month as string, 10);
      const y = parseInt(year as string, 10);
      const startDate = new Date(Date.UTC(y, m - 1, 1));
      const endDate = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
      query.date = { $gte: startDate, $lte: endDate };
    }

    const skip = (parseInt(page as string, 10) - 1) * parseInt(limit as string, 10);
    const expenses = await Expense.find(query)
      .sort({ date: -1 })
      .skip(skip)
      .limit(parseInt(limit as string, 10));

    const total = await Expense.countDocuments(query);

    res.json({ success: true, expenses, total });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/expenses/summary - Today & Monthly Summary with Breakdown & Budget
router.get('/summary', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const summary = await getExpenseSummary(userId);
    res.json({ success: true, summary });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/expenses/budget - Get monthly expense budget & current balance status
router.get('/budget', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const summary = await getExpenseSummary(userId);
    res.json({ success: true, budget: summary.budget });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// PUT /api/expenses/budget - Set, update, or clear (0) monthly expense budget
router.put('/budget', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const { monthlyBudget, alertPercent } = req.body;

    const parsedBudget = monthlyBudget === '' || monthlyBudget === null || monthlyBudget === undefined
      ? 0
      : Number(monthlyBudget);

    if (isNaN(parsedBudget) || parsedBudget < 0) {
      return res.status(400).json({ success: false, message: 'সঠিক মাসিক বাজেটের পরিমাণ দিন (০ বা তার বেশি)' });
    }

    const updateFields: Record<string, number> = {
      monthlyExpenseBudget: Math.round(parsedBudget)
    };

    if (alertPercent !== undefined && alertPercent !== null && alertPercent !== '') {
      const parsedAlert = Number(alertPercent);
      if (isNaN(parsedAlert) || parsedAlert < 10 || parsedAlert > 100) {
        return res.status(400).json({ success: false, message: 'সতর্কতার শতাংশ ১০% থেকে ১০০%-এর মধ্যে হতে হবে' });
      }
      updateFields.expenseBudgetAlertPercent = Math.round(parsedAlert);
    }

    await User.findByIdAndUpdate(userId, { $set: updateFields });
    const summary = await getExpenseSummary(userId);
    const budget = await getUserBudgetStatus(userId, summary.monthTotal);

    res.json({
      success: true,
      budget,
      message: parsedBudget > 0
        ? 'মাসিক বাজেট সফলভাবে সেট হয়েছে!'
        : 'মাসিক বাজেট বন্ধ করা হয়েছে।'
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// GET /api/expenses/income/summary - Daily, Weekly & Monthly Income Summary
router.get('/income/summary', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const income = await getIncomeSummary(userId);
    res.json({ success: true, income });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// POST /api/expenses - Create new expense or income manually
router.post('/', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const { title, amount, category, paymentMethod, date, notes, entryType } = req.body;

    if (!title || !amount) {
      return res.status(400).json({ success: false, message: 'Title and amount are required' });
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive amount is required' });
    }

    const parsedDate = date ? new Date(date) : new Date();
    const isIncome = entryType === 'income';

    if (isIncome) {
      const expense = await recordIncome(
        userId,
        String(title).trim(),
        numAmount,
        paymentMethod || 'cash',
        parsedDate,
        notes,
        category
      );
      return res.status(201).json({ success: true, expense });
    }

    const cat = category ? getExpenseCategoryById(category, title) : detectExpenseCategory(title);

    const expense = await Expense.create({
      userId,
      entryType: 'expense',
      title,
      amount: numAmount,
      category: cat.id,
      categoryBn: cat.nameBn,
      paymentMethod: paymentMethod || 'cash',
      date: parsedDate,
      notes
    });

    res.status(201).json({ success: true, expense });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// PUT /api/expenses/:id - Update an expense or income entry
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const { title, amount, category, paymentMethod, date, notes, entryType } = req.body;

    const existing = await Expense.findOne({ _id: req.params.id, userId }).select('entryType title').lean();
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Entry not found' });
    }

    const resolvedType: 'expense' | 'income' =
      entryType === 'income' || entryType === 'expense'
        ? entryType
        : existing.entryType === 'income'
          ? 'income'
          : 'expense';

    const updateData: any = { entryType: resolvedType };
    if (title !== undefined) {
      const trimmedTitle = String(title).trim();
      if (!trimmedTitle) {
        return res.status(400).json({ success: false, message: 'Title cannot be empty' });
      }
      updateData.title = trimmedTitle;
    }
    if (amount !== undefined) {
      const parsedAmount = parseFloat(amount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        return res.status(400).json({ success: false, message: 'Valid positive amount is required' });
      }
      updateData.amount = parsedAmount;
    }
    if (category !== undefined) {
      const fallbackText = typeof title === 'string' ? title : existing.title || '';
      const resolvedCat = resolvedType === 'income'
        ? getIncomeCategoryById(category, fallbackText)
        : getExpenseCategoryById(category, fallbackText);
      updateData.category = resolvedCat.id;
      updateData.categoryBn = resolvedCat.nameBn;
    }
    if (paymentMethod !== undefined) updateData.paymentMethod = paymentMethod;
    if (date !== undefined) updateData.date = new Date(date);
    if (notes !== undefined) updateData.notes = notes;

    const expense = await Expense.findOneAndUpdate(
      { _id: req.params.id, userId },
      { $set: updateData },
      { new: true }
    );

    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }

    res.json({ success: true, expense });
  } catch (err: any) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// DELETE /api/expenses/:id - Delete an expense
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id || (req as any).user?._id;
    const expense = await Expense.findOneAndDelete({ _id: req.params.id, userId });

    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }

    res.json({ success: true, message: 'Expense deleted successfully' });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message });
  }
});

export default router;

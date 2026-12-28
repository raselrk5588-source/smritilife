import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import UserUsageLog from '../models/UserUsageLog';

const JWT_SECRET = process.env.JWT_SECRET || 'smriti_secret_key_2026';
const WEB_PING_THROTTLE_MS = 5 * 60 * 1000;
const recentWebPings = new Map<string, number>();

export const protect = async (req: Request, res: Response, next: NextFunction) => {
  let token;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  } else if (req.query && req.query.token) {
    token = String(req.query.token);
  }

  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as { id: string };

      const user = await User.findById(decoded.id).select('-password');
      
      if (!user) {
        return res.status(401).json({ message: 'User not found' });
      }

      // Check device authorization (max 2 devices)
      const deviceId = req.headers['x-device-id'] as string;
      if (deviceId && user.deviceIds && user.deviceIds.length > 0 && !user.deviceIds.includes(deviceId)) {
        return res.status(401).json({ message: 'আপনার অ্যাকাউন্টটি অন্য ডিভাইস থেকে লগইন করায় এই ডিভাইসটি লগআউট হয়েছে।' });
      }

      req.user = { id: user.id };

      // Non-blocking throttled web activity tracking (max once per 5 min per user)
      const nowMs = Date.now();
      const lastPing = recentWebPings.get(user.id) || 0;
      if (nowMs - lastPing >= WEB_PING_THROTTLE_MS) {
        recentWebPings.set(user.id, nowMs);
        const now = new Date(nowMs);
        const dhakaDateStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Dhaka' });
        User.updateOne({ _id: user._id }, { $set: { lastWebActiveAt: now, lastActiveAt: now } }).catch(() => {});
        UserUsageLog.updateOne(
          { userId: user._id, dateStr: dhakaDateStr },
          { $inc: { webCount: 1 }, $set: { lastWebAt: now } },
          { upsert: true }
        ).catch(() => {});
      }

      next();
    } catch (error) {
      console.error(error);
      res.status(401).json({ message: 'Not authorized, token failed' });
    }
  }

  if (!token) {
    res.status(401).json({ message: 'Not authorized, no token' });
  }
};

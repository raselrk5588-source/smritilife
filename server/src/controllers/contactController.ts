import { Request, Response } from 'express';
import Contact from '../models/Contact';
import SpecialDate from '../models/SpecialDate';
import mongoose from 'mongoose';

async function syncContactSpecialDates(
  userId: string,
  contactId: mongoose.Types.ObjectId,
  contactName: string,
  body: any,
  replaceAll = false
) {
  const hasExplicitArray = Array.isArray(body?.specialDates);
  const entries: Array<{ type: string; date: string; title?: string }> = [];

  if (hasExplicitArray) {
    for (const item of body.specialDates) {
      if (item && item.date) {
        entries.push({
          type: item.type || 'Birthday',
          date: String(item.date),
          title: item.title
        });
      }
    }
  }
  if (body?.birthday) {
    entries.push({ type: 'Birthday', date: String(body.birthday), title: `${contactName}-এর জন্মদিন` });
  }
  if (body?.anniversary) {
    entries.push({ type: 'Anniversary', date: String(body.anniversary), title: `${contactName}-এর বিবাহবার্ষিকী` });
  }

  if (replaceAll && hasExplicitArray) {
    await SpecialDate.deleteMany({ userId, contactId });
  }

  for (const entry of entries) {
    const rawDate = String(entry.date).trim();
    let parsed: Date | null = null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      const [y, m, d] = rawDate.split('-').map(Number);
      parsed = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
    } else {
      const tmp = new Date(rawDate);
      if (!isNaN(tmp.getTime())) parsed = tmp;
    }
    if (!parsed) continue;

    const allowedTypes = ['Birthday', 'Anniversary', 'Custom', 'Other'];
    const sdType = allowedTypes.includes(entry.type) ? entry.type : 'Custom';
    const defaultTitle =
      sdType === 'Birthday'
        ? `${contactName}-এর জন্মদিন`
        : sdType === 'Anniversary'
        ? `${contactName}-এর বিবাহবার্ষিকী`
        : `${contactName}-এর বিশেষ দিন`;
    const sdTitle = (entry.title || defaultTitle).trim();

    if (replaceAll && hasExplicitArray) {
      await SpecialDate.create({
        userId,
        contactId,
        type: sdType,
        title: sdTitle,
        date: parsed,
        recurring: true
      });
    } else {
      await SpecialDate.findOneAndUpdate(
        { userId, contactId, type: sdType },
        { $set: { title: sdTitle, date: parsed, recurring: true } },
        { upsert: true, new: true }
      );
    }
  }
}

export const getContacts = async (req: Request, res: Response) => {
  try {
    const contacts = await Contact.find({ userId: req.user?.id }).sort({ name: 1 }).lean();
    const contactIds = contacts.map(c => c._id);
    const specialDates = contactIds.length > 0
      ? await SpecialDate.find({ userId: req.user?.id, contactId: { $in: contactIds } }).lean()
      : [];

    const sdMap = new Map<string, any[]>();
    for (const sd of specialDates) {
      const key = String(sd.contactId);
      if (!sdMap.has(key)) sdMap.set(key, []);
      sdMap.get(key)!.push({
        _id: sd._id,
        type: sd.type,
        title: sd.title,
        date: sd.date
      });
    }

    const enriched = contacts.map(c => ({
      ...c,
      specialDates: sdMap.get(String(c._id)) || []
    }));

    res.json(enriched);
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

export const createContact = async (req: Request, res: Response) => {
  try {
    const { name, nickname, phone, email, relationship, photo, notes } = req.body;
    const contact = new Contact({
      userId: req.user?.id,
      name,
      nickname,
      phone,
      email,
      relationship,
      photo,
      notes
    });
    const savedContact = await contact.save();
    if (req.user?.id) {
      await syncContactSpecialDates(req.user.id, savedContact._id as mongoose.Types.ObjectId, savedContact.name, req.body, false);
    }
    const specialDates = await SpecialDate.find({ userId: req.user?.id, contactId: savedContact._id }).lean();
    res.status(201).json({ ...savedContact.toObject(), specialDates });
  } catch (error: any) {
    res.status(400).json({ message: error.message });
  }
};

export const importContacts = async (req: Request, res: Response) => {
  try {
    const { contacts } = req.body;
    if (!Array.isArray(contacts) || contacts.length === 0) {
      return res.status(400).json({ message: 'No contacts provided' });
    }

    const createdList = [];
    for (const c of contacts) {
      if (!c.name || !c.phone) continue;
      const cleanPhone = c.phone.replace(/[\s\-\(\)]/g, '');
      const existing = await Contact.findOne({
        userId: req.user?.id,
        $or: [
          { phone: cleanPhone },
          { name: { $regex: new RegExp(`^${c.name.trim()}$`, 'i') } }
        ]
      });

      if (!existing) {
        const newContact = await Contact.create({
          userId: req.user?.id,
          name: c.name.trim(),
          phone: cleanPhone,
          email: c.email || undefined,
          relationship: c.relationship || 'Friend'
        });
        createdList.push(newContact);
      }
    }

    res.status(201).json({ message: `${createdList.length} contacts imported`, contacts: createdList });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

export const updateContact = async (req: Request, res: Response) => {
  try {
    const { name, nickname, phone, email, relationship, photo, notes } = req.body;
    const updatePayload: Record<string, any> = {};
    if (name !== undefined) updatePayload.name = name;
    if (nickname !== undefined) updatePayload.nickname = nickname;
    if (phone !== undefined) updatePayload.phone = phone;
    if (email !== undefined) updatePayload.email = email;
    if (relationship !== undefined) updatePayload.relationship = relationship;
    if (photo !== undefined) updatePayload.photo = photo;
    if (notes !== undefined) updatePayload.notes = notes;

    const updatedContact = await Contact.findOneAndUpdate(
      { _id: req.params.id, userId: req.user?.id },
      updatePayload,
      { new: true }
    );
    if (!updatedContact) return res.status(404).json({ message: 'Contact not found' });
    if (req.user?.id) {
      await syncContactSpecialDates(
        req.user.id,
        updatedContact._id as mongoose.Types.ObjectId,
        updatedContact.name,
        req.body,
        true
      );
    }
    const specialDates = await SpecialDate.find({ userId: req.user?.id, contactId: updatedContact._id }).lean();
    res.json({ ...updatedContact.toObject(), specialDates });
  } catch (error: any) {
    res.status(400).json({ message: error.message });
  }
};

export const deleteContact = async (req: Request, res: Response) => {
  try {
    const deletedContact = await Contact.findOneAndDelete({ _id: req.params.id, userId: req.user?.id });
    if (!deletedContact) return res.status(404).json({ message: 'Contact not found' });
    await SpecialDate.deleteMany({ userId: req.user?.id, contactId: deletedContact._id });
    res.json({ message: 'Contact deleted successfully' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

import { Router } from 'express';
import { z } from 'zod';
import { Category } from '../generated/prisma/client.js';
import { HttpError, notFound } from '../core/errors.js';
import { prisma } from '../core/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { idParam } from '../schemas/common.js';

export const messagesRouter = Router();

const sendMessageSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(1000),
});

const searchUsersSchema = z.object({
  q: z.string().trim().optional(),
  area: z.string().trim().optional(),
  category: z.nativeEnum(Category).optional(),
});

// רשימת משתמשים פעילים (לא חסומים) לחיפוש ושיחה
messagesRouter.get('/users', requireAuth, async (req, res) => {
  const { q, area, category } = searchUsersSchema.parse(req.query);
  const myId = req.user!.id;

  const users = await prisma.user.findMany({
    where: {
      id: { not: myId },
      isBlocked: false,
      ...(category && { preferredCategory: category }),
      ...(area && { area: { contains: area, mode: 'insensitive' } }),
      ...(q && {
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { area: { contains: q, mode: 'insensitive' } },
        ],
      }),
    },
    select: {
      id: true,
      name: true,
      area: true,
      level: true,
      isTrainer: true,
      preferredCategory: true,
    },
    orderBy: { name: 'asc' },
    take: 50,
  });

  res.json(users);
});

// רשימת שיחות אחרונות שלי (ללא משתמשים חסומים)
messagesRouter.get('/conversations', requireAuth, async (req, res) => {
  const myId = req.user!.id;

  const messages = await prisma.message.findMany({
    where: {
      OR: [{ senderId: myId }, { receiverId: myId }],
    },
    include: {
      sender: {
        select: { id: true, name: true, area: true, isTrainer: true, isBlocked: true, preferredCategory: true },
      },
      receiver: {
        select: { id: true, name: true, area: true, isTrainer: true, isBlocked: true, preferredCategory: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const map = new Map<
    string,
    {
      user: { id: string; name: string; area: string | null; isTrainer: boolean; preferredCategory: Category | null };
      lastMessage: string;
      lastMessageAt: string;
    }
  >();

  for (const m of messages) {
    const other = m.senderId === myId ? m.receiver : m.sender;
    if (other.isBlocked) continue;
    if (!map.has(other.id)) {
      map.set(other.id, {
        user: {
          id: other.id,
          name: other.name,
          area: other.area,
          isTrainer: other.isTrainer,
          preferredCategory: other.preferredCategory,
        },
        lastMessage: m.content,
        lastMessageAt: m.createdAt.toISOString(),
      });
    }
  }

  res.json(Array.from(map.values()));
});

// היסטוריית הודעות ביני לבין משתמש מסוים
messagesRouter.get('/:userId', requireAuth, async (req, res) => {
  const { id: otherId } = idParam.parse({ id: req.params.userId });
  const myId = req.user!.id;

  const other = await prisma.user.findUnique({
    where: { id: otherId },
    select: { id: true, name: true, area: true, isTrainer: true, isBlocked: true, preferredCategory: true },
  });
  if (!other || other.isBlocked) throw notFound('User');

  const messages = await prisma.message.findMany({
    where: {
      OR: [
        { senderId: myId, receiverId: otherId },
        { senderId: otherId, receiverId: myId },
      ],
    },
    orderBy: { createdAt: 'asc' },
  });

  res.json({
    user: {
      id: other.id,
      name: other.name,
      area: other.area,
      isTrainer: other.isTrainer,
      preferredCategory: other.preferredCategory,
    },
    messages: messages.map((m) => ({
      id: m.id,
      senderId: m.senderId,
      receiverId: m.receiverId,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
    })),
  });
});

// שליחת הודעה חדשה
messagesRouter.post('/:userId', requireAuth, async (req, res) => {
  const { id: otherId } = idParam.parse({ id: req.params.userId });
  const myId = req.user!.id;

  if (otherId === myId) {
    throw new HttpError(400, 'Cannot send messages to yourself', 'SELF_MESSAGE');
  }

  const { content } = sendMessageSchema.parse(req.body);

  const other = await prisma.user.findUnique({
    where: { id: otherId },
    select: { id: true, isBlocked: true },
  });
  if (!other || other.isBlocked) {
    throw new HttpError(403, 'Cannot message this user', 'USER_UNAVAILABLE');
  }

  const msg = await prisma.message.create({
    data: {
      senderId: myId,
      receiverId: otherId,
      content,
    },
  });

  res.status(201).json({
    id: msg.id,
    senderId: msg.senderId,
    receiverId: msg.receiverId,
    content: msg.content,
    createdAt: msg.createdAt.toISOString(),
  });
});
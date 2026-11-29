import { Router } from 'express';
import { forbidden, notFound } from '../core/errors.js';
import { prisma } from '../core/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { idParam } from '../schemas/common.js';
import { createPostSchema } from '../schemas/post.js';

export const postsRouter = Router();

const postAuthorSelect = {
  id: true,
  name: true,
  avatarUrl: true,
  isTrainer: true,
  role: true,
} as const;

// GET /api/posts/me - get current user's posts
postsRouter.get('/me', requireAuth, async (req, res) => {
  const posts = await prisma.post.findMany({
    where: { authorId: req.user!.id },
    include: {
      author: { select: postAuthorSelect },
    },
    orderBy: { createdAt: 'desc' },
  });

  res.json(posts);
});

// GET /api/posts - get recent community workout posts
postsRouter.get('/', async (_req, res) => {
  const posts = await prisma.post.findMany({
    include: {
      author: { select: postAuthorSelect },
    },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });

  res.json(posts);
});

// POST /api/posts - publish a new workout post
postsRouter.post('/', requireAuth, async (req, res) => {
  const data = createPostSchema.parse(req.body);

  const post = await prisma.post.create({
    data: {
      authorId: req.user!.id,
      caption: data.caption || null,
      imageUrl: data.imageUrl || null,
    },
    include: {
      author: { select: postAuthorSelect },
    },
  });

  res.status(201).json(post);
});

// DELETE /api/posts/:id - delete own post
postsRouter.delete('/:id', requireAuth, async (req, res) => {
  const { id } = idParam.parse(req.params);

  const existing = await prisma.post.findUnique({
    where: { id },
    select: { id: true, authorId: true },
  });

  if (!existing) {
    throw notFound('Post');
  }

  if (existing.authorId !== req.user!.id) {
    throw forbidden('ניתן למחוק רק פוסטים שפרסמת');
  }

  await prisma.post.delete({ where: { id } });
  res.json({ ok: true });
});
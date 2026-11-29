import { Router } from 'express';
import { HttpError, notFound } from '../core/errors.js';
import { prisma } from '../core/prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { idParam } from '../schemas/common.js';
import { createReviewSchema } from '../schemas/review.js';

export const reviewsRouter = Router();

// GET /api/reviews/trainers - list approved trainers with rating summary
reviewsRouter.get('/trainers', async (_req, res) => {
  const trainers = await prisma.user.findMany({
    where: {
      isTrainer: true,
      isBlocked: false,
    },
    select: {
      id: true,
      name: true,
      area: true,
      bio: true,
      avatarUrl: true,
      preferredCategory: true,
      reviewsReceived: {
        select: { rating: true },
      },
    },
    orderBy: { name: 'asc' },
  });

  const result = trainers.map(({ reviewsReceived, ...trainer }) => {
    const count = reviewsReceived.length;
    const sum = reviewsReceived.reduce((acc, r) => acc + r.rating, 0);
    const averageRating = count > 0 ? Number((sum / count).toFixed(1)) : null;

    return {
      ...trainer,
      averageRating,
      ratingCount: count,
    };
  });

  res.json(result);
});

// GET /api/reviews/trainer/:id - get rating summary + all reviews for a user/trainer
reviewsRouter.get('/trainer/:id', async (req, res) => {
  const { id } = idParam.parse(req.params);

  const reviews = await prisma.review.findMany({
    where: { trainerId: id },
    select: {
      id: true,
      rating: true,
      comment: true,
      createdAt: true,
      updatedAt: true,
      author: {
        select: {
          id: true,
          name: true,
          avatarUrl: true,
        },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  const count = reviews.length;
  const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
  const averageRating = count > 0 ? Number((sum / count).toFixed(1)) : null;

  res.json({
    trainerId: id,
    averageRating,
    count,
    reviews,
  });
});

// POST /api/reviews/trainer/:id - create or update rating & comment for a trainer
reviewsRouter.post('/trainer/:id', requireAuth, async (req, res) => {
  const { id: trainerId } = idParam.parse(req.params);
  const authorId = req.user!.id;

  if (trainerId === authorId) {
    throw new HttpError(400, 'לא ניתן לדרג את עצמך', 'SELF_REVIEW');
  }

  const trainer = await prisma.user.findUnique({
    where: { id: trainerId },
    select: { id: true, isTrainer: true, isBlocked: true },
  });

  if (!trainer || trainer.isBlocked) {
    throw notFound('Trainer');
  }

  if (!trainer.isTrainer) {
    throw new HttpError(400, 'ניתן לדרג רק מאמנים מוסמכים', 'NOT_A_TRAINER');
  }

  const data = createReviewSchema.parse(req.body);

  const review = await prisma.review.upsert({
    where: {
      trainerId_authorId: {
        trainerId,
        authorId,
      },
    },
    update: {
      rating: data.rating,
      comment: data.comment ?? null,
    },
    create: {
      trainerId,
      authorId,
      rating: data.rating,
      comment: data.comment ?? null,
    },
    select: {
      id: true,
      rating: true,
      comment: true,
      createdAt: true,
      updatedAt: true,
      author: {
        select: {
          id: true,
          name: true,
          avatarUrl: true,
        },
      },
    },
  });

  res.status(201).json(review);
});
import { Router } from 'express';
import { PlaylistVisibility } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../database/prisma';
import { authenticate, optionalAuthenticate } from '../../middleware/auth';
import { validateRequest } from '../../middleware/validate';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { sendSuccess } from '../../utils/response';

const router = Router();

const playlistSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(500).optional(),
  visibility: z.nativeEnum(PlaylistVisibility).default(PlaylistVisibility.PRIVATE),
});

const addItemSchema = z.object({
  contentId: z.string().uuid(),
});

router.get('/', authenticate, async (req, res, next) => {
  try {
    const scope = req.query.scope === 'public' ? 'public' : 'mine';
    const playlists = await prisma.playlist.findMany({
      where:
        scope === 'public'
          ? { deletedAt: null, visibility: PlaylistVisibility.PUBLIC }
          : { deletedAt: null, userId: req.user!.userId },
      include: {
        items: {
          include: { content: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    sendSuccess(res, playlists);
  } catch (err) {
    next(err);
  }
});

router.post('/', authenticate, validateRequest({ body: playlistSchema }), async (req, res, next) => {
  try {
    const created = await prisma.playlist.create({
      data: {
        userId: req.user!.userId,
        name: req.body.name,
        description: req.body.description,
        visibility: req.body.visibility,
      },
    });
    sendSuccess(res, created, 'Playlist created', 201);
  } catch (err) {
    next(err);
  }
});

router.get('/:id', optionalAuthenticate, async (req, res, next) => {
  try {
    const playlist = await prisma.playlist.findUnique({
      where: { id: String(req.params.id) },
      include: {
        items: {
          include: { content: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    });
    if (!playlist || playlist.deletedAt) throw new NotFoundError('Playlist not found');
    if (playlist.visibility === PlaylistVisibility.PRIVATE && playlist.userId !== req.user?.userId) {
      throw new ForbiddenError('This playlist is private');
    }
    sendSuccess(res, playlist);
  } catch (err) {
    next(err);
  }
});

router.put('/:id', authenticate, validateRequest({ body: playlistSchema.partial() }), async (req, res, next) => {
  try {
    const playlist = await prisma.playlist.findUnique({ where: { id: String(req.params.id) } });
    if (!playlist || playlist.deletedAt) throw new NotFoundError('Playlist not found');
    if (playlist.userId !== req.user!.userId) {
      throw new ForbiddenError('Only the playlist owner can update it');
    }
    const updated = await prisma.playlist.update({
      where: { id: playlist.id },
      data: req.body,
    });
    sendSuccess(res, updated, 'Playlist updated');
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', authenticate, async (req, res, next) => {
  try {
    const playlist = await prisma.playlist.findUnique({ where: { id: String(req.params.id) } });
    if (!playlist || playlist.deletedAt) throw new NotFoundError('Playlist not found');
    if (playlist.userId !== req.user!.userId) {
      throw new ForbiddenError('Only the playlist owner can delete it');
    }
    await prisma.playlist.update({
      where: { id: playlist.id },
      data: { deletedAt: new Date() },
    });
    sendSuccess(res, { deleted: true }, 'Playlist deleted');
  } catch (err) {
    next(err);
  }
});

router.post('/:id/items', authenticate, validateRequest({ body: addItemSchema }), async (req, res, next) => {
  try {
    const playlist = await prisma.playlist.findUnique({ where: { id: String(req.params.id) } });
    if (!playlist || playlist.deletedAt) throw new NotFoundError('Playlist not found');
    if (playlist.userId !== req.user!.userId) {
      throw new ForbiddenError('Only the playlist owner can modify items');
    }

    const existing = await prisma.playlistItem.findUnique({
      where: { playlistId_contentId: { playlistId: playlist.id, contentId: req.body.contentId } },
    });
    if (existing) {
      throw new ConflictError('Content is already in this playlist', 'DUPLICATE_PLAYLIST_ITEM');
    }

    const maxOrder = await prisma.playlistItem.aggregate({
      where: { playlistId: playlist.id },
      _max: { sortOrder: true },
    });

    const item = await prisma.playlistItem.create({
      data: {
        playlistId: playlist.id,
        contentId: req.body.contentId,
        sortOrder: (maxOrder._max.sortOrder ?? 0) + 1,
      },
      include: { content: true },
    });
    sendSuccess(res, item, 'Content added to playlist', 201);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id/items/:itemId', authenticate, async (req, res, next) => {
  try {
    const playlist = await prisma.playlist.findUnique({ where: { id: String(req.params.id) } });
    if (!playlist || playlist.deletedAt) throw new NotFoundError('Playlist not found');
    if (playlist.userId !== req.user!.userId) {
      throw new ForbiddenError('Only the playlist owner can remove items');
    }
    const item = await prisma.playlistItem.findFirst({
      where: { id: String(req.params.itemId), playlistId: playlist.id },
    });
    if (!item) throw new NotFoundError('Playlist item not found');
    await prisma.playlistItem.delete({ where: { id: item.id } });
    sendSuccess(res, { removed: true }, 'Item removed from playlist');
  } catch (err) {
    next(err);
  }
});

export default router;

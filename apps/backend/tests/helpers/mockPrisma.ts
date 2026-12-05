import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  BillingInterval,
  ContentType,
  ContentVisibility,
  MediaProcessingStatus,
  PlaylistVisibility,
  PublicationStatus,
  RoleName,
  SubscriptionStatus,
  SubscriptionTier,
  UserStatus,
} from '@prisma/client';

type Row = Record<string, any>;

function matchesWhere(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  for (const [key, cond] of Object.entries(where)) {
    if (cond === undefined) continue;
    if (key === 'OR' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesWhere(row, sub))) return false;
      continue;
    }
    if (key === 'AND' && Array.isArray(cond)) {
      if (!cond.every((sub) => matchesWhere(row, sub))) return false;
      continue;
    }
    // Compound unique keys
    if (key === 'userId_deviceFingerprint' && typeof cond === 'object') {
      if (row.userId !== cond.userId || row.deviceFingerprint !== cond.deviceFingerprint) return false;
      continue;
    }
    if (key === 'userId_contentId' && typeof cond === 'object') {
      if (row.userId !== cond.userId || row.contentId !== cond.contentId) return false;
      continue;
    }
    if (key === 'playlistId_contentId' && typeof cond === 'object') {
      if (row.playlistId !== cond.playlistId || row.contentId !== cond.contentId) return false;
      continue;
    }
    if (key === 'mediaAssetId_qualityLabel_format' && typeof cond === 'object') {
      if (
        row.mediaAssetId !== cond.mediaAssetId ||
        row.qualityLabel !== cond.qualityLabel ||
        row.format !== cond.format
      ) {
        return false;
      }
      continue;
    }
    if (key === 'roleId_permissionId' && typeof cond === 'object') {
      if (row.roleId !== cond.roleId || row.permissionId !== cond.permissionId) return false;
      continue;
    }

    const val = row[key];
    if (cond === null) {
      if (val !== null && val !== undefined) return false;
      continue;
    }
    if (typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond && Array.isArray(cond.in)) {
        if (!cond.in.includes(val)) return false;
      }
      if ('not' in cond) {
        if (val === cond.not) return false;
      }
      if ('gt' in cond) {
        if (!(val > cond.gt)) return false;
      }
      if ('gte' in cond) {
        if (!(val >= cond.gte)) return false;
      }
      if ('lt' in cond) {
        if (!(val < cond.lt)) return false;
      }
      if ('lte' in cond) {
        if (!(val <= cond.lte)) return false;
      }
      if ('contains' in cond) {
        const hay = String(val ?? '').toLowerCase();
        const needle = String(cond.contains ?? '').toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      // Relation filters like `categories: { some: { category: { slug } } }`
      if ('some' in cond && Array.isArray(val)) {
        if (!val.some((child: Row) => matchesWhere(child, cond.some))) return false;
      }
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

function applyData(existing: Row | null, data: Row): Row {
  const next: Row = existing ? { ...existing } : {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v) && 'increment' in v) {
      next[k] = Number(next[k] ?? 0) + Number(v.increment);
    } else {
      next[k] = v;
    }
  }
  return next;
}

export function createInMemoryPrisma() {
  const tables: Record<string, Row[]> = {
    user: [],
    role: [],
    permission: [],
    userRole: [],
    rolePermission: [],
    refreshToken: [],
    userDevice: [],
    loginSession: [],
    content: [],
    category: [],
    contentCategory: [],
    genre: [],
    contentGenre: [],
    contentMetadata: [],
    contentCast: [],
    contentTag: [],
    mediaAsset: [],
    mediaRendition: [],
    uploadSession: [],
    processingJob: [],
    processingLog: [],
    mediaThumbnail: [],
    storageObject: [],
    subscriptionPlan: [],
    subscription: [],
    subscriptionTransaction: [],
    paymentWebhook: [],
    entitlementRule: [],
    entitlementEvent: [],
    playbackSession: [],
    playbackToken: [],
    watchProgress: [],
    watchHistory: [],
    viewingEvent: [],
    playbackError: [],
    playlist: [],
    playlistItem: [],
    notification: [],
    auditLog: [],
    systemSetting: [],
    jobFailure: [],
    webhookEvent: [],
  };

  function hydrate(modelName: string, row: Row, include?: Row): Row {
    const out: Row = { ...row };
    if (!include) return out;

    if (modelName === 'user') {
      if (include.userRoles) {
        out.userRoles = tables.userRole
          .filter((ur) => ur.userId === row.id)
          .map((ur) => {
            const role = tables.role.find((r) => r.id === ur.roleId)!;
            return {
              ...ur,
              role: include.userRoles?.include?.role
                ? hydrate('role', role, include.userRoles.include.role.include)
                : role,
            };
          });
      }
      if (include.subscriptions) {
        let subs = tables.subscription.filter((s) => s.userId === row.id);
        subs.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
        if (include.subscriptions.take) subs = subs.slice(0, include.subscriptions.take);
        out.subscriptions = subs.map((s) => hydrate('subscription', s, include.subscriptions.include));
      }
      if (include.transactions) {
        out.transactions = tables.subscriptionTransaction.filter((t) => t.userId === row.id);
      }
      if (include.entitlementEvents) {
        out.entitlementEvents = tables.entitlementEvent.filter((e) => e.userId === row.id);
      }
      if (include.devices) {
        out.devices = tables.userDevice.filter((d) => d.userId === row.id);
      }
    }

    if (modelName === 'role' && include.rolePermissions) {
      out.rolePermissions = tables.rolePermission
        .filter((rp) => rp.roleId === row.id)
        .map((rp) => ({
          ...rp,
          permission: tables.permission.find((p) => p.id === rp.permissionId)!,
        }));
    }

    if (modelName === 'subscription' && include.plan) {
      out.plan = tables.subscriptionPlan.find((p) => p.id === row.planId) ?? null;
    }

    if (modelName === 'content') {
      if (include.categories) {
        out.categories = tables.contentCategory
          .filter((cc) => cc.contentId === row.id)
          .map((cc) => ({ ...cc, category: tables.category.find((c) => c.id === cc.categoryId)! }));
      }
      if (include.genres) {
        out.genres = tables.contentGenre
          .filter((cg) => cg.contentId === row.id)
          .map((cg) => ({ ...cg, genre: tables.genre.find((g) => g.id === cg.genreId)! }));
      }
      if (include.metadata) {
        out.metadata = tables.contentMetadata.find((m) => m.contentId === row.id) ?? null;
      }
      if (include.cast) {
        out.cast = tables.contentCast.filter((c) => c.contentId === row.id);
      }
      if (include.tags) {
        out.tags = tables.contentTag.filter((t) => t.contentId === row.id);
      }
      if (include.entitlementRules) {
        out.entitlementRules = tables.entitlementRule.filter((r) => r.contentId === row.id && r.isActive);
      }
      if (include.mediaAssets) {
        let assets = tables.mediaAsset.filter((a) => a.contentId === row.id && matchesWhere(a, include.mediaAssets.where));
        if (include.mediaAssets.take) assets = assets.slice(0, include.mediaAssets.take);
        out.mediaAssets = assets.map((a) => hydrate('mediaAsset', a, include.mediaAssets.include));
      }
    }

    if (modelName === 'mediaAsset') {
      if (include.content) out.content = tables.content.find((c) => c.id === row.contentId) ?? null;
      if (include.renditions) out.renditions = tables.mediaRendition.filter((r) => r.mediaAssetId === row.id);
      if (include.thumbnails) out.thumbnails = tables.mediaThumbnail.filter((t) => t.mediaAssetId === row.id);
      if (include.storageObjects) out.storageObjects = tables.storageObject.filter((s) => s.mediaAssetId === row.id);
      if (include.uploadSessions) out.uploadSessions = tables.uploadSession.filter((u) => u.mediaAssetId === row.id);
      if (include.processingJobs) {
        out.processingJobs = tables.processingJob
          .filter((j) => j.mediaAssetId === row.id)
          .map((j) => hydrate('processingJob', j, include.processingJobs.include));
      }
    }

    if (modelName === 'uploadSession' && include.mediaAsset) {
      const asset = tables.mediaAsset.find((a) => a.id === row.mediaAssetId);
      out.mediaAsset = asset ? hydrate('mediaAsset', asset, include.mediaAsset.include) : null;
    }

    if (modelName === 'processingJob') {
      if (include.mediaAsset) {
        const asset = tables.mediaAsset.find((a) => a.id === row.mediaAssetId);
        out.mediaAsset = asset ? hydrate('mediaAsset', asset, include.mediaAsset.include) : null;
      }
      if (include.logs) out.logs = tables.processingLog.filter((l) => l.processingJobId === row.id);
      if (include.failures) out.failures = tables.jobFailure.filter((f) => f.processingJobId === row.id);
    }

    if (modelName === 'playbackSession') {
      if (include.mediaAsset) out.mediaAsset = tables.mediaAsset.find((a) => a.id === row.mediaAssetId) ?? null;
      if (include.device) out.device = tables.userDevice.find((d) => d.id === row.deviceId) ?? null;
    }

    if (modelName === 'playlist' && include.items) {
      out.items = tables.playlistItem
        .filter((i) => i.playlistId === row.id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((i) => ({ ...i, content: tables.content.find((c) => c.id === i.contentId) ?? null }));
    }

    if ((modelName === 'watchProgress' || modelName === 'watchHistory') && include.content) {
      const content = tables.content.find((c) => c.id === row.contentId);
      out.content = content ? hydrate('content', content, include.content.include) : null;
    }

    if (modelName === 'auditLog' && include.actor) {
      out.actor = tables.user.find((u) => u.id === row.actorId) ?? null;
    }

    return out;
  }

  function makeModel(modelName: string) {
    const rows = tables[modelName];
    return {
      async findUnique(args: { where: Row; include?: Row; select?: Row }) {
        const found = rows.find((r) => matchesWhere(r, args.where));
        return found ? hydrate(modelName, found, args.include) : null;
      },
      async findFirst(args: { where?: Row; include?: Row; orderBy?: Row } = {}) {
        let matched = rows.filter((r) => matchesWhere(r, args.where));
        if (args.orderBy) {
          const [[k, dir]] = Object.entries(args.orderBy);
          matched = [...matched].sort((a, b) => (dir === 'desc' ? (a[k] < b[k] ? 1 : -1) : a[k] > b[k] ? 1 : -1));
        }
        return matched[0] ? hydrate(modelName, matched[0], args.include) : null;
      },
      async findMany(args: { where?: Row; include?: Row; orderBy?: Row; skip?: number; take?: number } = {}) {
        let matched = rows.filter((r) => matchesWhere(r, args.where));
        if (args.orderBy) {
          const [[k, dir]] = Object.entries(args.orderBy);
          matched = [...matched].sort((a, b) => (dir === 'desc' ? (a[k] < b[k] ? 1 : -1) : a[k] > b[k] ? 1 : -1));
        }
        if (args.skip) matched = matched.slice(args.skip);
        if (args.take) matched = matched.slice(0, args.take);
        return matched.map((r) => hydrate(modelName, r, args.include));
      },
      async create(args: { data: Row; include?: Row }) {
        const now = new Date();
        const { categories, genres, tags, metadata, entitlementRules, ...scalar } = args.data;
        const created: Row = {
          id: scalar.id ?? crypto.randomUUID(),
          createdAt: scalar.createdAt ?? now,
          updatedAt: now,
          deletedAt: scalar.deletedAt ?? null,
          ...scalar,
        };
        if (modelName === 'user') {
          created.status = created.status ?? UserStatus.ACTIVE;
        }
        if (modelName === 'userDevice') {
          created.isRevoked = created.isRevoked ?? false;
          created.lastSeenAt = created.lastSeenAt ?? now;
        }
        if (modelName === 'playbackSession') {
          created.revokedAt = created.revokedAt ?? null;
        }
        if (modelName === 'playbackToken') {
          created.revokedAt = created.revokedAt ?? null;
        }
        if (modelName === 'content') {
          created.publicationStatus = created.publicationStatus ?? PublicationStatus.DRAFT;
          created.popularityScore = created.popularityScore ?? 0;
        }
        if (modelName === 'processingJob') {
          created.attempts = created.attempts ?? 0;
          created.maxAttempts = created.maxAttempts ?? 3;
        }
        if (modelName === 'subscription') {
          created.version = created.version ?? 1;
          created.cancelAtPeriodEnd = created.cancelAtPeriodEnd ?? false;
        }
        rows.push(created);

        if (modelName === 'content') {
          if (categories?.create) {
            for (const c of categories.create) tables.contentCategory.push({ contentId: created.id, categoryId: c.categoryId });
          }
          if (genres?.create) {
            for (const g of genres.create) tables.contentGenre.push({ contentId: created.id, genreId: g.genreId });
          }
          if (tags?.create) {
            for (const t of tags.create) tables.contentTag.push({ id: crypto.randomUUID(), contentId: created.id, tag: t.tag });
          }
          if (metadata?.create) {
            tables.contentMetadata.push({ id: crypto.randomUUID(), contentId: created.id, ...metadata.create });
          }
          if (entitlementRules?.create) {
            tables.entitlementRule.push({ id: crypto.randomUUID(), contentId: created.id, ...entitlementRules.create });
          }
        }

        return hydrate(modelName, created, args.include);
      },
      async createMany(args: { data: Row[] }) {
        for (const d of args.data) {
          await makeModel(modelName).create({ data: d });
        }
        return { count: args.data.length };
      },
      async update(args: { where: Row; data: Row; include?: Row }) {
        const idx = rows.findIndex((r) => matchesWhere(r, args.where));
        if (idx === -1) throw new Error(`Record not found in ${modelName}`);
        rows[idx] = { ...applyData(rows[idx], args.data), updatedAt: new Date() };
        return hydrate(modelName, rows[idx], args.include);
      },
      async updateMany(args: { where?: Row; data: Row }) {
        let count = 0;
        for (let i = 0; i < rows.length; i++) {
          if (matchesWhere(rows[i], args.where)) {
            rows[i] = { ...applyData(rows[i], args.data), updatedAt: new Date() };
            count++;
          }
        }
        return { count };
      },
      async upsert(args: { where: Row; update: Row; create: Row; include?: Row }) {
        const idx = rows.findIndex((r) => matchesWhere(r, args.where));
        if (idx >= 0) {
          rows[idx] = { ...applyData(rows[idx], args.update), updatedAt: new Date() };
          return hydrate(modelName, rows[idx], args.include);
        }
        return makeModel(modelName).create({ data: args.create, include: args.include });
      },
      async delete(args: { where: Row }) {
        const idx = rows.findIndex((r) => matchesWhere(r, args.where));
        if (idx === -1) throw new Error(`Record not found in ${modelName}`);
        const [removed] = rows.splice(idx, 1);
        return removed;
      },
      async deleteMany(args: { where?: Row } = {}) {
        const before = rows.length;
        tables[modelName] = rows.filter((r) => !matchesWhere(r, args.where));
        return { count: before - tables[modelName].length };
      },
      async count(args: { where?: Row } = {}) {
        return rows.filter((r) => matchesWhere(r, args.where)).length;
      },
      async aggregate(args: { where?: Row; _max?: Record<string, boolean> }) {
        const matched = rows.filter((r) => matchesWhere(r, args.where));
        const maxOut: Row = {};
        if (args._max) {
          for (const k of Object.keys(args._max)) {
            maxOut[k] = matched.reduce((acc, r) => (r[k] > acc ? r[k] : acc), 0);
          }
        }
        return { _max: maxOut };
      },
      async groupBy(args: { by: string[] }) {
        const groups = new Map<string, number>();
        for (const r of rows) {
          const k = String(r[args.by[0]]);
          groups.set(k, (groups.get(k) ?? 0) + 1);
        }
        return Array.from(groups.entries()).map(([val, count]) => ({
          [args.by[0]]: val,
          _count: { id: count },
        }));
      },
    };
  }

  const client: Record<string, any> = {
    $on: () => undefined,
    $queryRaw: async () => [{ '?column?': 1 }],
    $disconnect: async () => undefined,
    $transaction: async (fnOrOps: any) => {
      if (typeof fnOrOps === 'function') {
        return fnOrOps(client);
      }
      return Promise.all(fnOrOps);
    },
    _tables: tables,
    async seedDefaults() {
      const pwHash = await bcrypt.hash('StreamSphere123!', 8);
      const perms = [
        'catalog:read',
        'catalog:write',
        'catalog:publish',
        'catalog:delete',
        'categories:manage',
        'media:upload',
        'media:read',
        'media:process',
        'media:retry',
        'playback:stream',
        'playlists:manage_own',
        'subscriptions:manage_own',
        'subscriptions:support_read',
        'users:read',
        'analytics:read',
        'audit:read',
      ];
      for (const code of perms) {
        tables.permission.push({ id: crypto.randomUUID(), code, description: code });
      }
      for (const rName of Object.values(RoleName)) {
        const roleId = crypto.randomUUID();
        tables.role.push({ id: roleId, name: rName, description: rName });
        for (const p of tables.permission) {
          if (rName === RoleName.ADMIN || (rName === RoleName.VIEWER && p.code.startsWith('playback')) || (rName === RoleName.CONTENT_EDITOR && p.code.startsWith('catalog')) || (rName === RoleName.MEDIA_OPS && p.code.startsWith('media'))) {
            tables.rolePermission.push({ id: crypto.randomUUID(), roleId, permissionId: p.id });
          }
        }
      }

      const freePlanId = crypto.randomUUID();
      const basicPlanId = crypto.randomUUID();
      const proPlanId = crypto.randomUUID();
      tables.subscriptionPlan.push(
        {
          id: freePlanId,
          code: 'FREE',
          name: 'Free',
          description: 'Free tier',
          tier: SubscriptionTier.FREE,
          billingInterval: BillingInterval.FREE,
          priceCents: 0,
          currency: 'USD',
          maxConcurrentStreams: 1,
          maxVideoQuality: '480p',
          trialDays: 0,
          isActive: true,
        },
        {
          id: basicPlanId,
          code: 'BASIC_MONTHLY',
          name: 'Basic Monthly',
          description: 'Basic HD',
          tier: SubscriptionTier.BASIC,
          billingInterval: BillingInterval.MONTHLY,
          priceCents: 999,
          currency: 'USD',
          maxConcurrentStreams: 2,
          maxVideoQuality: '1080p',
          trialDays: 7,
          isActive: true,
        },
        {
          id: proPlanId,
          code: 'PRO_ANNUAL',
          name: 'Pro Annual',
          description: 'Pro 4K',
          tier: SubscriptionTier.PRO,
          billingInterval: BillingInterval.ANNUAL,
          priceCents: 15999,
          currency: 'USD',
          maxConcurrentStreams: 4,
          maxVideoQuality: '4K',
          trialDays: 14,
          isActive: true,
        },
      );

      const addUser = (email: string, roleName: RoleName, planId: string, subStatus: SubscriptionStatus, endOffsetMs: number) => {
        const uid = crypto.randomUUID();
        tables.user.push({
          id: uid,
          email,
          passwordHash: pwHash,
          fullName: email.split('@')[0],
          status: UserStatus.ACTIVE,
          emailVerified: true,
          deletedAt: null,
          createdAt: new Date(),
        });
        const role = tables.role.find((r) => r.name === roleName)!;
        tables.userRole.push({ id: crypto.randomUUID(), userId: uid, roleId: role.id });
        tables.subscription.push({
          id: crypto.randomUUID(),
          userId: uid,
          planId,
          status: subStatus,
          currentPeriodStart: new Date(Date.now() - 86400_000),
          currentPeriodEnd: new Date(Date.now() + endOffsetMs),
          cancelAtPeriodEnd: false,
          version: 1,
          createdAt: new Date(),
        });
        return uid;
      };

      const adminId = addUser('admin@streamsphere.local', RoleName.ADMIN, proPlanId, SubscriptionStatus.ACTIVE, 365 * 86400_000);
      addUser('editor@streamsphere.local', RoleName.CONTENT_EDITOR, proPlanId, SubscriptionStatus.ACTIVE, 365 * 86400_000);
      const opsId = addUser('ops@streamsphere.local', RoleName.MEDIA_OPS, proPlanId, SubscriptionStatus.ACTIVE, 365 * 86400_000);
      addUser('support@streamsphere.local', RoleName.SUBSCRIPTION_SUPPORT, freePlanId, SubscriptionStatus.ACTIVE, 365 * 86400_000);
      addUser('viewer.pro@streamsphere.local', RoleName.VIEWER, proPlanId, SubscriptionStatus.ACTIVE, 365 * 86400_000);
      addUser('viewer.free@streamsphere.local', RoleName.VIEWER, freePlanId, SubscriptionStatus.ACTIVE, 365 * 86400_000);
      addUser('viewer.expired@streamsphere.local', RoleName.VIEWER, proPlanId, SubscriptionStatus.EXPIRED, -86400_000);

      const catId = crypto.randomUUID();
      tables.category.push({ id: catId, name: 'Sci-Fi', slug: 'sci-fi', sortOrder: 1 });
      const genreId = crypto.randomUUID();
      tables.genre.push({ id: genreId, name: 'Cyberpunk', slug: 'cyberpunk' });

      const proContentId = crypto.randomUUID();
      tables.content.push({
        id: proContentId,
        slug: 'neon-horizon-2099',
        title: 'Neon Horizon 2099',
        description: 'Orbital systems thriller',
        synopsis: 'Full synopsis',
        releaseYear: 2026,
        durationSeconds: 3600,
        language: 'en',
        ageRating: 'TV-14',
        contentType: ContentType.MOVIE,
        publicationStatus: PublicationStatus.PUBLISHED,
        visibility: ContentVisibility.SUBSCRIBER_ONLY,
        requiredTier: SubscriptionTier.PRO,
        isFeatured: true,
        popularityScore: 98,
        createdById: adminId,
        deletedAt: null,
        createdAt: new Date(),
      });
      tables.contentCategory.push({ contentId: proContentId, categoryId: catId });
      tables.contentGenre.push({ contentId: proContentId, genreId });
      tables.entitlementRule.push({
        id: crypto.randomUUID(),
        contentId: proContentId,
        requiredTier: SubscriptionTier.PRO,
        allowTrial: true,
        isActive: true,
      });
      tables.mediaAsset.push({
        id: crypto.randomUUID(),
        contentId: proContentId,
        uploadedById: opsId,
        originalFilename: 'neon.mp4',
        mimeType: 'video/mp4',
        fileSizeBytes: 1056,
        storageKey: 'uploads/test-stream.mp4',
        status: MediaProcessingStatus.COMPLETED,
        deletedAt: null,
        createdAt: new Date(),
      });

      const basicContentId = crypto.randomUUID();
      tables.content.push({
        id: basicContentId,
        slug: 'orbital-silence',
        title: 'Orbital Silence',
        description: 'Deep space survival thriller',
        synopsis: 'Full synopsis',
        releaseYear: 2025,
        durationSeconds: 3200,
        language: 'en',
        ageRating: 'PG-13',
        contentType: ContentType.MOVIE,
        publicationStatus: PublicationStatus.PUBLISHED,
        visibility: ContentVisibility.SUBSCRIBER_ONLY,
        requiredTier: SubscriptionTier.BASIC,
        isFeatured: true,
        popularityScore: 92,
        createdById: adminId,
        deletedAt: null,
        createdAt: new Date(),
      });
      tables.contentCategory.push({ contentId: basicContentId, categoryId: catId });
      tables.contentGenre.push({ contentId: basicContentId, genreId });
      tables.entitlementRule.push({
        id: crypto.randomUUID(),
        contentId: basicContentId,
        requiredTier: SubscriptionTier.BASIC,
        allowTrial: true,
        isActive: true,
      });
      tables.mediaAsset.push({
        id: crypto.randomUUID(),
        contentId: basicContentId,
        uploadedById: opsId,
        originalFilename: 'orbital.mp4',
        mimeType: 'video/mp4',
        fileSizeBytes: 1056,
        storageKey: 'uploads/test-stream.mp4',
        status: MediaProcessingStatus.COMPLETED,
        deletedAt: null,
        createdAt: new Date(),
      });
    },
  };

  for (const name of Object.keys(tables)) {
    client[name] = makeModel(name);
  }

  return client;
}

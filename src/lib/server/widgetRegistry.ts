import crypto from 'node:crypto';
import type { WidgetFeatureId } from '../../types/trade.js';
import {
  filterSnapshotByFeatures,
  type WidgetSnapshotPayload,
} from '../widgets/widgetSnapshot.js';

export interface StoredWidgetConfig {
  userId: string;
  platform: 'windows' | 'android';
  features: WidgetFeatureId[];
  compactMode: boolean;
  refreshIntervalSec: number;
  snapshot: WidgetSnapshotPayload;
  updatedAt: number;
}

interface StoredWidgetToken {
  userId: string;
  tokenHash: string;
  last4: string;
  issuedAt: number;
}

function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

export class WidgetRegistry {
  private readonly configs = new Map<string, StoredWidgetConfig>();
  private readonly tokensByUser = new Map<string, StoredWidgetToken>();

  saveSnapshot(params: {
    userId: string;
    platform: 'windows' | 'android';
    features: WidgetFeatureId[];
    compactMode: boolean;
    refreshIntervalSec: number;
    snapshot: WidgetSnapshotPayload;
  }): StoredWidgetConfig {
    const entry: StoredWidgetConfig = {
      userId: params.userId,
      platform: params.platform,
      features: [...params.features],
      compactMode: params.compactMode,
      refreshIntervalSec: params.refreshIntervalSec,
      snapshot: params.snapshot,
      updatedAt: Date.now(),
    };
    this.configs.set(params.userId, entry);
    return entry;
  }

  getConfig(userId: string): StoredWidgetConfig | null {
    return this.configs.get(userId) ?? null;
  }

  getFilteredData(userId: string): Record<string, unknown> | null {
    const cfg = this.configs.get(userId);
    if (!cfg) return null;
    return {
      platform: cfg.platform,
      compactMode: cfg.compactMode,
      refreshIntervalSec: cfg.refreshIntervalSec,
      ...filterSnapshotByFeatures(cfg.snapshot, cfg.features),
    };
  }

  issueToken(userId: string): {
    token: string;
    last4: string;
    issuedAt: number;
  } {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = sha256Hex(rawToken);
    const issuedAt = Date.now();
    const last4 = rawToken.slice(-4);
    this.tokensByUser.set(userId, {
      userId,
      tokenHash,
      last4,
      issuedAt,
    });
    return { token: rawToken, last4, issuedAt };
  }

  getTokenMetadata(userId: string): {
    configured: boolean;
    last4: string | null;
    issuedAt: number | null;
  } {
    const existing = this.tokensByUser.get(userId);
    if (!existing) {
      return { configured: false, last4: null, issuedAt: null };
    }
    return {
      configured: true,
      last4: existing.last4,
      issuedAt: existing.issuedAt,
    };
  }

  revokeToken(userId: string): boolean {
    return this.tokensByUser.delete(userId);
  }

  clearUser(userId: string): void {
    this.configs.delete(userId);
    this.tokensByUser.delete(userId);
  }

  resolveUserIdByToken(rawToken: string): string | null {
    const trimmed = (rawToken || '').trim();
    if (trimmed.length < 16) return null;
    const candidateHash = sha256Hex(trimmed);
    for (const record of this.tokensByUser.values()) {
      if (safeHexEqual(candidateHash, record.tokenHash)) {
        return record.userId;
      }
    }
    return null;
  }
}

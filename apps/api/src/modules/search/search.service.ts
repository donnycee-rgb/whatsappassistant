import { Inject, Injectable } from '@nestjs/common';
import { Prisma, type Visibility } from '@prisma/client';
import type { SearchResponse, SearchResultItem } from '@george/shared';
import { APP_CONFIG } from '../../config/config.tokens';
import type { AppConfig } from '../../config/env';
import { decodeCursor, encodeCursor } from '../../common/cursor';
import { AppError } from '../../common/errors';
import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.service';
import { buildPublicSearchCard } from '../visibility/visibility.service';

interface SearchCursorPayload {
  s: number;
  i: string;
  d: number;
}

interface SearchRow {
  id: string;
  handle: string;
  type: 'PERSON' | 'BUSINESS';
  display_name: string;
  display_name_vis: Visibility;
  headline: string | null;
  headline_vis: Visibility;
  occupation_vis: Visibility;
  occupation_name: string | null;
  services: string[];
  services_vis: Visibility;
  organisations_vis: Visibility;
  location_vis: Visibility;
  county_name: string | null;
  photo_object_key: string | null;
  photo_vis: Visibility;
  verified_business_at: Date | null;
  organisations: { name: string }[] | null;
  score: number;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (match) => `\\${match}`);
}

/**
 * Trigram search over the PUBLIC-only search document (pg_trgm, GIN index).
 * Query text, filters, cursor position and viewer id are passed as bound
 * parameters through Prisma.sql - no string-built SQL. Results are mapped
 * through the visibility service's public card builder so restricted fields
 * can never appear.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async search(
    viewerId: string | null,
    query: { q: string; cursor?: string; countyId?: string; occupationId?: string },
  ): Promise<SearchResponse> {
    const settings = this.config.scraping;
    let cursor: SearchCursorPayload | null = null;
    if (query.cursor) {
      const decoded = decodeCursor<Partial<SearchCursorPayload>>(query.cursor, this.config.otp.hmacSecret);
      if (
        !decoded ||
        typeof decoded.s !== 'number' ||
        !Number.isFinite(decoded.s) ||
        typeof decoded.i !== 'string' ||
        !UUID_PATTERN.test(decoded.i) ||
        typeof decoded.d !== 'number' ||
        !Number.isInteger(decoded.d) ||
        decoded.d < 1
      ) {
        throw AppError.badRequest('INVALID_CURSOR');
      }
      if (decoded.d > settings.searchMaxPageDepth) {
        throw new AppError(400, 'DEPTH_LIMIT_REACHED');
      }
      cursor = { s: decoded.s, i: decoded.i, d: decoded.d };
    }

    const q = query.q.trim().toLowerCase();
    const likePattern = `%${escapeLike(q)}%`;
    const pageSize = settings.searchPageSize;
    const countyId = query.countyId ?? null;
    const occupationId = query.occupationId ?? null;
    const viewer = viewerId ?? null;
    const cursorScore = cursor ? cursor.s : null;
    const cursorId = cursor ? cursor.i : null;

    const rows = await this.prisma.$queryRaw<SearchRow[]>`
      WITH ranked AS (
        SELECT
          p.id,
          p.handle,
          p.type,
          p.display_name,
          p.display_name_vis,
          p.headline,
          p.headline_vis,
          p.occupation_vis,
          o.name AS occupation_name,
          p.services,
          p.services_vis,
          p.organisations_vis,
          p.location_vis,
          c.name AS county_name,
          p.photo_object_key,
          p.photo_vis,
          p.verified_business_at,
          COALESCE(
            (SELECT json_agg(po.name ORDER BY po.sort_order) FROM profile_organisations po WHERE po.profile_id = p.id),
            '[]'::json
          ) AS organisations,
          (
            word_similarity(${q}, p.search_text)
            + CASE WHEN p.search_text ILIKE ${likePattern} ESCAPE '\\' THEN 0.5 ELSE 0 END
          )::float8 AS score
        FROM profiles p
        JOIN users u ON u.id = p.user_id AND u.deleted_at IS NULL
        LEFT JOIN occupations o ON o.id = p.occupation_id
        LEFT JOIN counties c ON c.id = p.county_id
        WHERE p.status = 'PUBLISHED'::"ProfileStatus"
          AND p.search_text <> ''
          AND (
            p.search_text ILIKE ${likePattern} ESCAPE '\\'
            OR word_similarity(${q}, p.search_text) >= 0.35
          )
          AND (${countyId}::uuid IS NULL OR (p.county_id = ${countyId}::uuid AND p.location_vis = 'PUBLIC'::"Visibility"))
          AND (${occupationId}::uuid IS NULL OR (p.occupation_id = ${occupationId}::uuid AND p.occupation_vis = 'PUBLIC'::"Visibility"))
          AND (
            ${viewer}::uuid IS NULL
            OR NOT EXISTS (
              SELECT 1 FROM blocks b
              WHERE b.blocker_profile_id = p.id AND b.blocked_user_id = ${viewer}::uuid
            )
          )
      )
      SELECT * FROM ranked
      WHERE (
        ${cursorScore}::float8 IS NULL
        OR score < ${cursorScore}::float8
        OR (score = ${cursorScore}::float8 AND id > ${cursorId}::uuid)
      )
      ORDER BY score DESC, id ASC
      LIMIT ${pageSize + 1}
    `;

    void Prisma;
    const hasMore = rows.length > pageSize;
    const page = hasMore ? rows.slice(0, pageSize) : rows;

    const items: SearchResultItem[] = [];
    for (const row of page) {
      const { card, photoObjectKey } = buildPublicSearchCard({
        handle: row.handle,
        type: row.type,
        displayName: row.display_name,
        displayNameVis: row.display_name_vis,
        headline: row.headline,
        headlineVis: row.headline_vis,
        occupationVis: row.occupation_vis,
        occupation: row.occupation_name ? { name: row.occupation_name } : null,
        services: row.services ?? [],
        servicesVis: row.services_vis,
        organisations: row.organisations ?? [],
        organisationsVis: row.organisations_vis,
        locationVis: row.location_vis,
        county: row.county_name ? { name: row.county_name } : null,
        photoObjectKey: row.photo_object_key,
        photoVis: row.photo_vis,
        verifiedBusinessAt: row.verified_business_at ? new Date(row.verified_business_at) : null,
      });
      if (photoObjectKey) {
        card.photoUrl = await this.storage.signedGetUrl(photoObjectKey);
      }
      items.push(card);
    }

    let nextCursor: string | null = null;
    const last = page[page.length - 1];
    if (hasMore && last) {
      const nextDepth = (cursor?.d ?? 0) + 1;
      nextCursor =
        nextDepth > settings.searchMaxPageDepth
          ? null
          : encodeCursor({ s: last.score, i: last.id, d: nextDepth }, this.config.otp.hmacSecret);
    }
    return { items, nextCursor };
  }
}

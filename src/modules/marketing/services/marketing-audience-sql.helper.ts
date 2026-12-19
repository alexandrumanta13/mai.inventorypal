import { BadRequestException } from '@nestjs/common';
import {
  MarketingSegment,
  MarketingSegmentCondition,
  MarketingSegmentMatchMode,
  MarketingSegmentOperator,
} from '../entities/marketing-segment.entity';

export const RISKY_SEGMENT_NAME_REGEX =
  /(unsub|dezabon|bounce|spam|invalid|blocat|opt[\s_-]*out|reclamat|abuse|do[\s_-]*not[\s_-]*send|blacklist|supprim|supress)/i;

export const CAMPAIGN_RECENCY_ORDERING = 'recent_orders_and_engagement';

export function detectRiskySegmentName(
  name?: string | null,
  sourceLabel?: string | null,
): boolean {
  const combined = `${name || ''} ${sourceLabel || ''}`.trim();
  if (!combined) return false;
  return RISKY_SEGMENT_NAME_REGEX.test(combined);
}

export interface AudienceCrmAliases {
  emailAlias: string;
  customerAlias: string;
  storeCdAlias: string | null;
  permissionExpr: string;
}

const SQL_OPERATOR_MAP: Record<Exclude<MarketingSegmentOperator, 'in'>, string> = {
  eq: '=',
  gte: '>=',
  lte: '<=',
  gt: '>',
  lt: '<',
};

function resolveNumericOp(operator?: MarketingSegmentOperator, fallback: Exclude<MarketingSegmentOperator, 'in'> = 'gte'): string {
  if (!operator || operator === 'in') return SQL_OPERATOR_MAP[fallback];
  return SQL_OPERATOR_MAP[operator] || SQL_OPERATOR_MAP[fallback];
}

function toSafeNumber(value: unknown, label: string): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw new BadRequestException(`Invalid numeric value for segment condition "${label}".`);
  }
  return num;
}

function toPositiveDays(value: unknown, label: string): number {
  const days = Math.floor(toSafeNumber(value, label));
  if (days < 1 || days > 3650) {
    throw new BadRequestException(`Days condition "${label}" must be between 1 and 3650.`);
  }
  return days;
}

export function buildCrmOrderMetricExpressions(aliases: AudienceCrmAliases) {
  if (aliases.storeCdAlias) {
    return {
      orderCountExpr: `COALESCE(${aliases.storeCdAlias}.order_count, 0)`,
      totalSpentExpr: `COALESCE(${aliases.storeCdAlias}.total_spent, 0)`,
      lastOrderDateExpr: `${aliases.storeCdAlias}.last_order_date`,
    };
  }
  return {
    orderCountExpr: `COALESCE(${aliases.customerAlias}.total_orders, 0)`,
    totalSpentExpr: `COALESCE(${aliases.customerAlias}.total_spent, 0)`,
    lastOrderDateExpr: `${aliases.customerAlias}.last_order_date`,
  };
}

export function buildRecentRealDeliveryPredicate(
  emailIdExpr: string,
  days: number,
): { sql: string; params: unknown[] } {
  const safeDays = toPositiveDays(days, 'skipEmailedWithinDays');
  return {
    sql: `(
      EXISTS (
        SELECT 1
        FROM marketing_events me_del
        WHERE me_del.emailId = ${emailIdExpr}
          AND me_del.eventType = 'delivery'
          AND me_del.occurredAt >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
      )
      OR EXISTS (
        SELECT 1
        FROM marketing_campaign_recipients mcr_del
        INNER JOIN marketing_delivery_attempts mda_del ON mda_del.recipientId = mcr_del.id
        WHERE mcr_del.emailId = ${emailIdExpr}
          AND mda_del.provider <> 'noop'
          AND mda_del.status IN ('sent', 'delivered')
          AND mda_del.createdAt >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
      )
    )`,
    params: [safeDays, safeDays],
  };
}

export function buildSingleConditionPredicate(
  condition: MarketingSegmentCondition,
  aliases: AudienceCrmAliases,
): { sql: string; params: unknown[] } {
  const { emailAlias, customerAlias } = aliases;
  const metrics = buildCrmOrderMetricExpressions(aliases);

  switch (condition.field) {
    case 'ordered_within_days': {
      const days = toPositiveDays(condition.value, condition.field);
      return {
        sql: `(${metrics.lastOrderDateExpr} IS NOT NULL AND ${metrics.lastOrderDateExpr} >= DATE_SUB(CURDATE(), INTERVAL ? DAY))`,
        params: [days],
      };
    }
    case 'not_ordered_within_days': {
      const days = toPositiveDays(condition.value, condition.field);
      return {
        sql: `(${metrics.lastOrderDateExpr} IS NULL OR ${metrics.lastOrderDateExpr} < DATE_SUB(CURDATE(), INTERVAL ? DAY))`,
        params: [days],
      };
    }
    case 'order_count': {
      const op = resolveNumericOp(condition.operator, 'gte');
      const val = Math.max(0, Math.floor(toSafeNumber(condition.value, condition.field)));
      return { sql: `(${metrics.orderCountExpr} ${op} ?)`, params: [val] };
    }
    case 'total_spent': {
      const op = resolveNumericOp(condition.operator, 'gte');
      const val = Math.max(0, toSafeNumber(condition.value, condition.field));
      return { sql: `(${metrics.totalSpentExpr} ${op} ?)`, params: [val] };
    }
    case 'average_order_value': {
      const op = resolveNumericOp(condition.operator, 'gte');
      const val = Math.max(0, toSafeNumber(condition.value, condition.field));
      return {
        sql: `(CASE WHEN ${metrics.orderCountExpr} > 0 THEN (${metrics.totalSpentExpr} / ${metrics.orderCountExpr}) ELSE 0 END ${op} ?)`,
        params: [val],
      };
    }
    case 'opened_within_days': {
      const days = toPositiveDays(condition.value, condition.field);
      return {
        sql: `EXISTS (
          SELECT 1 FROM marketing_events me_open
          WHERE me_open.emailId = ${emailAlias}.id
            AND me_open.eventType = 'open'
            AND me_open.occurredAt >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
        )`,
        params: [days],
      };
    }
    case 'clicked_within_days': {
      const days = toPositiveDays(condition.value, condition.field);
      return {
        sql: `EXISTS (
          SELECT 1 FROM marketing_events me_click
          WHERE me_click.emailId = ${emailAlias}.id
            AND me_click.eventType = 'click'
            AND me_click.occurredAt >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
        )`,
        params: [days],
      };
    }
    case 'not_opened_within_days': {
      const days = toPositiveDays(condition.value, condition.field);
      return {
        sql: `NOT EXISTS (
          SELECT 1 FROM marketing_events me_noopen
          WHERE me_noopen.emailId = ${emailAlias}.id
            AND me_noopen.eventType = 'open'
            AND me_noopen.occurredAt >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? DAY)
        )`,
        params: [days],
      };
    }
    case 'acquisition_source': {
      const values = (Array.isArray(condition.value) ? condition.value : [condition.value])
        .map((item) => String(item || '').trim())
        .filter(Boolean);
      if (!values.length) throw new BadRequestException('acquisition_source requires at least one value.');
      return {
        sql: values.length === 1
          ? `(${emailAlias}.acquisitionSource = ?)`
          : `(${emailAlias}.acquisitionSource IN (${values.map(() => '?').join(', ')}))`,
        params: values,
      };
    }
    case 'email_domain': {
      const values = (Array.isArray(condition.value) ? condition.value : [condition.value])
        .map((item) => String(item || '').trim().toLowerCase())
        .filter(Boolean);
      if (!values.length) throw new BadRequestException('email_domain requires at least one value.');
      return {
        sql: values.length === 1
          ? `(${emailAlias}.email_domain = ?)`
          : `(${emailAlias}.email_domain IN (${values.map(() => '?').join(', ')}))`,
        params: values,
      };
    }
    case 'city': {
      const val = String(condition.value || '').trim();
      if (!val) throw new BadRequestException('city condition requires a non-empty value.');
      return { sql: `(LOWER(${customerAlias}.city) = LOWER(?))`, params: [val] };
    }
    case 'state': {
      const val = String(condition.value || '').trim();
      if (!val) throw new BadRequestException('state condition requires a non-empty value.');
      return { sql: `(LOWER(${customerAlias}.state) = LOWER(?))`, params: [val] };
    }
    case 'quality_score': {
      const op = resolveNumericOp(condition.operator, 'gte');
      const val = toSafeNumber(condition.value, condition.field);
      return { sql: `(COALESCE(${emailAlias}.qualityScore, 0) ${op} ?)`, params: [val] };
    }
    case 'marketing_permission': {
      const val = String(condition.value || '').trim();
      if (!val) throw new BadRequestException('marketing_permission requires a value.');
      return { sql: `(${aliases.permissionExpr} = ?)`, params: [val] };
    }
    case 'send_eligibility': {
      const val = String(condition.value || '').trim();
      if (!val) throw new BadRequestException('send_eligibility requires a value.');
      return { sql: `(${emailAlias}.sendEligibility = ?)`, params: [val] };
    }
    default:
      throw new BadRequestException(`Unsupported segment condition field "${(condition as any).field}".`);
  }
}

export function buildConditionsGroupPredicate(
  conditions: MarketingSegmentCondition[] | null | undefined,
  matchMode: MarketingSegmentMatchMode = 'all',
  aliases: AudienceCrmAliases,
): { sql: string; params: unknown[] } {
  if (!conditions?.length) {
    return { sql: '1 = 1', params: [] };
  }
  const joiner = matchMode === 'any' ? ' OR ' : ' AND ';
  const parts: string[] = [];
  const params: unknown[] = [];
  for (const cond of conditions) {
    const built = buildSingleConditionPredicate(cond, aliases);
    parts.push(built.sql);
    params.push(...built.params);
  }
  return {
    sql: parts.length === 1 ? parts[0] : `(${parts.join(joiner)})`,
    params,
  };
}

export function buildSavedSegmentPredicate(
  segment: Pick<
    MarketingSegment,
    'id' | 'domainId' | 'matchMode' | 'conditions' | 'sourceType' | 'isLocked'
  >,
  aliases: AudienceCrmAliases,
  campaignDomainId: number | null = null,
): { sql: string; params: unknown[] } {
  if (segment.isLocked || segment.sourceType !== 'rules') {
    return {
      sql: `EXISTS (SELECT 1 FROM marketing_segment_members sm WHERE sm.segmentId = ? AND sm.emailId = ${aliases.emailAlias}.id)`,
      params: [Number(segment.id)],
    };
  }

  // If the segment specifies its own domainId different from campaign's storeCdAlias, scope its order metrics cleanly
  const segmentDomainId = segment.domainId ? Number(segment.domainId) : null;
  if (segmentDomainId && segmentDomainId !== campaignDomainId) {
    const subAliases: AudienceCrmAliases = {
      emailAlias: aliases.emailAlias,
      customerAlias: aliases.customerAlias,
      storeCdAlias: 'seg_cd',
      permissionExpr: aliases.permissionExpr,
    };
    const inner = buildConditionsGroupPredicate(segment.conditions, segment.matchMode, subAliases);
    return {
      sql: `EXISTS (
        SELECT 1 FROM customer_domains seg_cd
        WHERE seg_cd.customer_id = ${aliases.emailAlias}.customer_id
          AND seg_cd.domain_id = ?
          AND ${inner.sql}
      )`,
      params: [segmentDomainId, ...inner.params],
    };
  }

  const parts: string[] = [];
  const params: unknown[] = [];
  if (segmentDomainId && aliases.storeCdAlias) {
    parts.push(`(${aliases.storeCdAlias}.domain_id IS NOT NULL OR ${aliases.customerAlias}.primary_domain_id = ?)`);
    params.push(segmentDomainId);
  }
  const group = buildConditionsGroupPredicate(segment.conditions, segment.matchMode, aliases);
  parts.push(group.sql);
  params.push(...group.params);

  return {
    sql: parts.length === 1 ? parts[0] : `(${parts.join(' AND ')})`,
    params,
  };
}

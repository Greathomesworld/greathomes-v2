import { staffRepository } from '../../auth/repositories/staffRepository';
import { staffService } from '../../auth/services/staffService';

/**
 * Safely resolves staff display names without exposing staff emails, credentials, or PII.
 * Uses a single targeted `WHERE id IN (...)` query when `staffRepository.findByIds` is available.
 */
export async function resolveStaffDisplayNameMap(
  staffIds: Array<string | null | undefined>
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(
    new Set(
      staffIds
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => id.length > 0)
    )
  );

  const map = new Map<string, string>();
  if (uniqueIds.length === 0) return map;

  if (typeof staffRepository.findByIds === 'function') {
    try {
      const rows = await staffRepository.findByIds(uniqueIds);
      for (const s of rows) {
        map.set(s.id, s.name);
      }
      return map;
    } catch {
      // Fall back to direct service lookups below
    }
  }

  try {
    const listed = await staffService.listStaff({ page: 1, limit: 100, enabled: 'ALL' });
    for (const s of listed.items) {
      map.set(s.id, s.name);
    }
  } catch {
    // Fall back to direct lookups below
  }

  const missing = uniqueIds.filter((id) => !map.has(id));
  if (missing.length > 0) {
    await Promise.all(
      missing.map(async (id) => {
        try {
          const staff = await staffService.getStaffById(id);
          if (staff) {
            map.set(id, staff.name);
          }
        } catch {
          // Ignore deleted/missing staff references
        }
      })
    );
  }

  return map;
}

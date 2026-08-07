import * as fs from 'fs';
import * as path from 'path';
import { AppRole, RoleMappingConfig } from '../types/roles.types';
import { logger } from '../logger';

const VALID_ROLES = new Set<string>(Object.values(AppRole));

/**
 * Validates a parsed object against the RoleMappingConfig shape.
 * Throws a descriptive error if invalid, so misconfiguration is caught at startup.
 */
export function validateRoleMappingConfig(raw: unknown): RoleMappingConfig {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('ROLE_MAPPING must be a JSON object mapping group emails to role arrays');
  }

  const config = raw as Record<string, unknown>;

  for (const [groupEmail, roles] of Object.entries(config)) {
    if (!Array.isArray(roles)) {
      throw new Error(
        `ROLE_MAPPING: value for group "${groupEmail}" must be an array of role strings`,
      );
    }
    for (const role of roles) {
      if (typeof role !== 'string' || !VALID_ROLES.has(role)) {
        throw new Error(
          `ROLE_MAPPING: invalid role "${role}" for group "${groupEmail}". ` +
            `Valid roles: ${Array.from(VALID_ROLES).join(', ')}`,
        );
      }
    }
  }

  return config as RoleMappingConfig;
}

/**
 * Loads the role-mapping configuration from (in priority order):
 *
 * 1. The `ROLE_MAPPING` environment variable (JSON string).
 * 2. The file path in `ROLE_MAPPING_CONFIG_FILE` (defaults to `./config/role-mapping.json`).
 * 3. An empty config `{}` if neither source exists (logs a warning).
 *
 * Throws on parse or validation errors so the service fails fast at startup
 * rather than silently assigning wrong roles at runtime.
 */
export function loadRoleMappingConfig(): RoleMappingConfig {
  // --- Priority 1: environment variable ---
  const envValue = process.env.ROLE_MAPPING;
  if (envValue) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(envValue);
    } catch (err) {
      throw new Error(
        `Failed to parse ROLE_MAPPING environment variable as JSON: ${String(err)}`,
      );
    }
    const config = validateRoleMappingConfig(parsed);
    logger.info('Role mapping config loaded from ROLE_MAPPING env var', {
      group_count: Object.keys(config).length,
    });
    return config;
  }

  // --- Priority 2: config file ---
  const configFilePath =
    process.env.ROLE_MAPPING_CONFIG_FILE ??
    path.resolve(process.cwd(), 'config', 'role-mapping.json');

  if (fs.existsSync(configFilePath)) {
    let raw: string;
    try {
      raw = fs.readFileSync(configFilePath, 'utf8');
    } catch (err) {
      throw new Error(
        `Failed to read role-mapping config file "${configFilePath}": ${String(err)}`,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(
        `Failed to parse role-mapping config file "${configFilePath}" as JSON: ${String(err)}`,
      );
    }
    const config = validateRoleMappingConfig(parsed);
    logger.info('Role mapping config loaded from file', {
      file: configFilePath,
      group_count: Object.keys(config).length,
    });
    return config;
  }

  // --- Priority 3: empty fallback ---
  logger.warn(
    'No ROLE_MAPPING env var or config file found — using empty role mapping. ' +
      'All users will receive no roles and will be denied access to protected resources.',
  );
  return {};
}

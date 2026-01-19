//import { D1Database } from '@cloudflare/workers-types';
import { drizzle } from 'drizzle-orm/d1';
//import * as schema from './schema';
import * as schemaTables from './schema';
// 导入关系定义
import * as schemaRelations from './relations';

// 将表和关系合并成一个完整的 schema 对象
const schema = { ...schemaTables, ...schemaRelations };

export function getDrizzleDB(d1: D1Database) {
  return drizzle(d1, { schema });
}

export type DrizzleDB = ReturnType<typeof getDrizzleDB>;
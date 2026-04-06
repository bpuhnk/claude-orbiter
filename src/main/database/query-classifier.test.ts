import { describe, it, expect } from 'vitest'
import { classifyQuery, checkQueryPermission } from './query-classifier'

describe('classifyQuery', () => {
  it('classifies SELECT as read', () => {
    expect(classifyQuery('SELECT * FROM users')).toBe('read')
  })

  it('classifies EXPLAIN as read', () => {
    expect(classifyQuery('EXPLAIN ANALYZE SELECT 1')).toBe('read')
  })

  it('classifies WITH (CTE) as read', () => {
    expect(classifyQuery('WITH cte AS (SELECT 1) SELECT * FROM cte')).toBe('read')
  })

  it('classifies SHOW as read', () => {
    expect(classifyQuery('SHOW search_path')).toBe('read')
  })

  it('classifies INSERT as write', () => {
    expect(classifyQuery('INSERT INTO users (name) VALUES (\'test\')')).toBe('write')
  })

  it('classifies UPDATE as write', () => {
    expect(classifyQuery('UPDATE users SET name = \'test\'')).toBe('write')
  })

  it('classifies DELETE as write', () => {
    expect(classifyQuery('DELETE FROM users WHERE id = 1')).toBe('write')
  })

  it('classifies CREATE TABLE as ddl', () => {
    expect(classifyQuery('CREATE TABLE test (id int)')).toBe('ddl')
  })

  it('classifies ALTER TABLE as ddl', () => {
    expect(classifyQuery('ALTER TABLE users ADD COLUMN email text')).toBe('ddl')
  })

  it('classifies DROP as ddl', () => {
    expect(classifyQuery('DROP TABLE IF EXISTS temp')).toBe('ddl')
  })

  it('classifies TRUNCATE as ddl', () => {
    expect(classifyQuery('TRUNCATE TABLE logs')).toBe('ddl')
  })

  it('classifies GRANT as admin', () => {
    expect(classifyQuery('GRANT SELECT ON users TO readonly')).toBe('admin')
  })

  it('classifies VACUUM as admin', () => {
    expect(classifyQuery('VACUUM ANALYZE users')).toBe('admin')
  })

  it('classifies BEGIN/COMMIT/ROLLBACK as read (transaction control)', () => {
    expect(classifyQuery('BEGIN')).toBe('read')
    expect(classifyQuery('COMMIT')).toBe('read')
    expect(classifyQuery('ROLLBACK')).toBe('read')
  })

  it('classifies SET/RESET as admin (prevents read-only bypass)', () => {
    expect(classifyQuery('SET SESSION CHARACTERISTICS AS TRANSACTION READ WRITE')).toBe('admin')
    expect(classifyQuery('SET search_path TO public')).toBe('admin')
    expect(classifyQuery('RESET ALL')).toBe('admin')
    expect(classifyQuery('DISCARD ALL')).toBe('admin')
  })

  // MySQL-specific syntax
  it('classifies REPLACE INTO as write (MySQL)', () => {
    expect(classifyQuery('REPLACE INTO users SET name = \'test\'')).toBe('write')
  })

  it('classifies LOAD DATA as write (MySQL)', () => {
    expect(classifyQuery('LOAD DATA INFILE \'/tmp/data.csv\' INTO TABLE users')).toBe('write')
  })

  it('classifies OPTIMIZE TABLE as admin (MySQL)', () => {
    expect(classifyQuery('OPTIMIZE TABLE users')).toBe('admin')
  })

  it('classifies REPAIR TABLE as admin (MySQL)', () => {
    expect(classifyQuery('REPAIR TABLE users')).toBe('admin')
  })

  it('classifies USE as admin (MySQL schema switch — session state change)', () => {
    expect(classifyQuery('USE my_database')).toBe('admin')
  })

  // SQLite-specific syntax
  it('classifies PRAGMA as read (SQLite)', () => {
    expect(classifyQuery('PRAGMA table_info("users")')).toBe('read')
  })

  // Cross-database statements
  it('classifies CALL as write (stored procedures)', () => {
    expect(classifyQuery('CALL update_totals()')).toBe('write')
  })

  it('classifies EXECUTE as write (prepared statements)', () => {
    expect(classifyQuery('EXECUTE my_plan')).toBe('write')
  })

  it('classifies COPY as write (PG bulk import)', () => {
    expect(classifyQuery('COPY users FROM STDIN')).toBe('write')
  })

  it('classifies DO as admin (PG anonymous block)', () => {
    expect(classifyQuery('DO $$ BEGIN RAISE NOTICE \'test\'; END $$')).toBe('admin')
  })

  it('classifies ATTACH as admin (SQLite)', () => {
    expect(classifyQuery('ATTACH DATABASE \'other.db\' AS other')).toBe('admin')
  })

  it('classifies DETACH as admin (SQLite)', () => {
    expect(classifyQuery('DETACH DATABASE other')).toBe('admin')
  })

  // Comment handling
  it('strips comments before classifying', () => {
    expect(classifyQuery('-- this is a comment\nSELECT 1')).toBe('read')
    expect(classifyQuery('/* block comment */ INSERT INTO t VALUES (1)')).toBe('write')
  })

  it('handles nested/complex comments', () => {
    expect(classifyQuery('/* INSERT */ SELECT 1')).toBe('read')
    expect(classifyQuery('-- SELECT\nDROP TABLE users')).toBe('ddl')
  })

  it('handles comment-only input', () => {
    expect(classifyQuery('-- just a comment')).toBe('unknown')
    expect(classifyQuery('/* nothing */')).toBe('unknown')
  })

  it('returns unknown for empty string', () => {
    expect(classifyQuery('')).toBe('unknown')
    expect(classifyQuery('   ')).toBe('unknown')
  })

  it('is case insensitive', () => {
    expect(classifyQuery('select 1')).toBe('read')
    expect(classifyQuery('Insert into t values (1)')).toBe('write')
  })
})

describe('checkQueryPermission', () => {
  it('allows reads in read-only mode', () => {
    expect(checkQueryPermission('SELECT 1', 'read-only').allowed).toBe(true)
  })

  it('blocks writes in read-only mode', () => {
    const result = checkQueryPermission('INSERT INTO t VALUES (1)', 'read-only')
    expect(result.allowed).toBe(false)
    expect(result.reason).toContain('read-write')
  })

  it('blocks DDL in read-only mode', () => {
    expect(checkQueryPermission('CREATE TABLE t (id int)', 'read-only').allowed).toBe(false)
  })

  it('allows reads and writes in read-write mode', () => {
    expect(checkQueryPermission('SELECT 1', 'read-write').allowed).toBe(true)
    expect(checkQueryPermission('INSERT INTO t VALUES (1)', 'read-write').allowed).toBe(true)
  })

  it('blocks DDL in read-write mode', () => {
    const result = checkQueryPermission('DROP TABLE users', 'read-write')
    expect(result.allowed).toBe(false)
    expect(result.reason).toContain('admin')
  })

  it('blocks unknown statements in read-write mode', () => {
    const result = checkQueryPermission('SOMETHINGUNKNOWN', 'read-write')
    expect(result.allowed).toBe(false)
    expect(result.reason).toContain('read-write')
  })

  it('blocks SET in read-only mode (prevents bypass)', () => {
    expect(checkQueryPermission('SET SESSION CHARACTERISTICS AS TRANSACTION READ WRITE', 'read-only').allowed).toBe(false)
  })

  it('blocks ATTACH in read-write mode', () => {
    expect(checkQueryPermission('ATTACH DATABASE \'other.db\' AS other', 'read-write').allowed).toBe(false)
  })

  it('allows everything in admin mode', () => {
    expect(checkQueryPermission('SELECT 1', 'admin').allowed).toBe(true)
    expect(checkQueryPermission('INSERT INTO t VALUES (1)', 'admin').allowed).toBe(true)
    expect(checkQueryPermission('DROP TABLE users', 'admin').allowed).toBe(true)
    expect(checkQueryPermission('GRANT ALL ON t TO public', 'admin').allowed).toBe(true)
  })
})

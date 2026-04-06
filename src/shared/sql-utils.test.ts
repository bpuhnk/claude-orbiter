import { describe, it, expect } from 'vitest'
import { quoteIdent, qualifiedTable, paramPlaceholder, buildShowIndexesQuery, buildUpdateStatement, buildPagedSelect } from './sql-utils'

describe('quoteIdent', () => {
  it('quotes a simple name', () => {
    expect(quoteIdent('users')).toBe('"users"')
  })

  it('escapes embedded double quotes', () => {
    expect(quoteIdent('my"table')).toBe('"my""table"')
  })

  it('escapes multiple double quotes', () => {
    expect(quoteIdent('a""b"c')).toBe('"a""""b""c"')
  })

  it('handles empty string', () => {
    expect(quoteIdent('')).toBe('""')
  })

  it('handles SQL keywords', () => {
    expect(quoteIdent('select')).toBe('"select"')
    expect(quoteIdent('TABLE')).toBe('"TABLE"')
  })

  it('handles names with spaces', () => {
    expect(quoteIdent('my table')).toBe('"my table"')
  })

  it('rejects null bytes', () => {
    expect(() => quoteIdent('test\0name')).toThrow('null byte')
  })
})

describe('qualifiedTable', () => {
  it('always fully qualifies', () => {
    expect(qualifiedTable('users', 'public')).toBe('"public"."users"')
  })

  it('qualifies with custom schema', () => {
    expect(qualifiedTable('orders', 'sales')).toBe('"sales"."orders"')
  })

  it('escapes both schema and table', () => {
    expect(qualifiedTable('my"table', 'my"schema')).toBe('"my""schema"."my""table"')
  })
})

describe('paramPlaceholder', () => {
  it('returns $N for postgresql', () => {
    expect(paramPlaceholder('postgresql', 1)).toBe('$1')
    expect(paramPlaceholder('postgresql', 5)).toBe('$5')
  })

  it('returns ? for mysql', () => {
    expect(paramPlaceholder('mysql', 1)).toBe('?')
    expect(paramPlaceholder('mysql', 5)).toBe('?')
  })

  it('returns ? for sqlite', () => {
    expect(paramPlaceholder('sqlite', 1)).toBe('?')
  })
})

describe('buildShowIndexesQuery', () => {
  it('uses pg_indexes for postgresql', () => {
    const { sql, params } = buildShowIndexesQuery('postgresql', 'users', 'public')
    expect(sql).toContain('pg_indexes')
    expect(sql).toContain('$1')
    expect(sql).toContain('$2')
    expect(params).toEqual(['public', 'users'])
  })

  it('uses SHOW INDEX for mysql', () => {
    const { sql, params } = buildShowIndexesQuery('mysql', 'users', 'mydb')
    expect(sql).toContain('SHOW INDEX')
    expect(params).toEqual([])
  })

  it('uses sqlite_master for sqlite', () => {
    const { sql, params } = buildShowIndexesQuery('sqlite', 'users', 'main')
    expect(sql).toContain('sqlite_master')
    expect(params).toEqual(['users'])
  })
})

describe('buildPagedSelect', () => {
  it('uses $1/$2 for postgresql with window function', () => {
    const { sql, params } = buildPagedSelect('postgresql', 'users', 'public', 100, 0)
    expect(sql).toContain('__orb_total__')
    expect(sql).toContain('$1')
    expect(sql).toContain('$2')
    expect(params).toEqual([100, 0])
  })

  it('uses ? for mysql without window function', () => {
    const { sql, params } = buildPagedSelect('mysql', 'users', 'mydb', 50, 100)
    expect(sql).not.toContain('__orb_total__')
    expect(sql).toContain('?')
    expect(params).toEqual([50, 100])
  })

  it('uses ? for sqlite without window function', () => {
    const { sql, params } = buildPagedSelect('sqlite', 'data', 'main', 25, 0)
    expect(sql).not.toContain('__orb_total__')
    expect(sql).toContain('?')
    expect(params).toEqual([25, 0])
  })
})

describe('buildUpdateStatement', () => {
  it('builds PG update with $N params', () => {
    const { sql, params } = buildUpdateStatement('postgresql', 'users', 'public', ['id'], [42], { name: 'Alice' })
    expect(sql).toContain('$1')
    expect(sql).toContain('$2')
    expect(params).toEqual([42, 'Alice'])
  })

  it('builds MySQL update with ? params', () => {
    const { sql, params } = buildUpdateStatement('mysql', 'users', 'mydb', ['id'], [1], { email: 'a@b.com' })
    expect(sql).toContain('?')
    expect(sql).not.toContain('$')
    expect(params).toEqual([1, 'a@b.com'])
  })

  it('handles composite primary keys', () => {
    const { sql, params } = buildUpdateStatement('postgresql', 'order_items', 'public', ['order_id', 'item_id'], [10, 20], { qty: 5 })
    expect(sql).toContain('$1')
    expect(sql).toContain('$2')
    expect(sql).toContain('$3')
    expect(params).toEqual([10, 20, 5])
  })

  it('quotes identifiers with special characters', () => {
    const { sql } = buildUpdateStatement('postgresql', 'my table', 'public', ['my col'], [1], { 'other col': 'val' })
    expect(sql).toContain('"my table"')
    expect(sql).toContain('"my col"')
    expect(sql).toContain('"other col"')
  })
})

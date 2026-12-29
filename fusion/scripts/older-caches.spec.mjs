import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '../..')
const workflow = readFileSync(join(ROOT, '.github/workflows/verify.yml'), 'utf8')

/* Answers the list from a file, one page, and writes down each delete. */
const GH = `#!/usr/bin/env bash
if [ "$2" = -X ]; then echo "\${4##*/}" >> "$FOLDER/deleted"; [ "\${4##*/}" != 404 ]; else cat "$FOLDER/caches"; fi
`

const cache = (id, key, day, ref = 'refs/heads/main') => ({
  created_at: `2027-01-0${day}T06:00:00Z`,
  id,
  key,
  ref,
})

/* The ids the script deletes of these caches. */
const deleted = (...caches) => {
  const folder = mkdtempSync(join(tmpdir(), 'older-caches-'))
  try {
    writeFileSync(join(folder, 'gh'), GH, { mode: 0o755 })
    writeFileSync(join(folder, 'caches'), JSON.stringify([{ actions_caches: caches }]))
    const { status, stderr } = spawnSync('bash', [join(ROOT, '.github/scripts/older-caches.sh')], {
      encoding: 'utf8',
      env: {
        ...process.env,
        FOLDER: folder,
        GITHUB_REPOSITORY: 'fusion/test',
        PATH: `${folder}:${process.env.PATH}`,
      },
    })
    expect({ status, stderr }).toEqual({ status: 0, stderr: '' })
    const log = join(folder, 'deleted')
    return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(Number) : []
  } finally {
    rmSync(folder, { recursive: true })
  }
}

describe('the older Cargo caches on main', () => {
  test('an older cache of a job goes, and the only one of another stays', () => {
    expect(
      deleted(
        cache(1, 'v0-rust-1.98-clippy-Linux-x64-6ff13d87-916b436b', 4),
        cache(2, 'v0-rust-1.98-clippy-Linux-x64-6ff13d87-0a0b0c0d', 5),
        cache(3, 'v1-rust-1.98-cli-Linux-x64-06ef00ad-916b436b', 4),
      ),
    ).toEqual([1])
  })

  test('each target of the binaries is a job of its own', () => {
    expect(
      deleted(
        cache(1, 'v0-rust-cortex-x86_64-apple-darwin-build-Darwin-arm64-5711143c-916b436b', 4),
        cache(2, 'v0-rust-cortex-x86_64-apple-darwin-build-Darwin-arm64-a72e6595-916b436b', 5),
        cache(3, 'v0-rust-cortex-aarch64-apple-darwin-build-Darwin-arm64-5711143c-916b436b', 4),
        cache(4, 'v0-rust-helix-x86_64-apple-darwin-build-Darwin-arm64-5711143c-916b436b', 4),
      ),
    ).toEqual([1])
  })

  test("a new toolchain's cache replaces the one before", () => {
    expect(
      deleted(
        cache(1, 'v1-rust-1.98-cli-Linux-x64-06ef00ad-916b436b', 4),
        cache(2, 'v2-rust-1.99-cli-Linux-x64-0a0b0c0d-916b436b', 5),
      ),
    ).toEqual([1])
  })

  test("the site's build cache of an older lockfile goes", () => {
    expect(
      deleted(
        cache(1, `next-turbopack-Linux-${'a'.repeat(64)}`, 3),
        cache(2, `next-turbopack-Linux-${'b'.repeat(64)}`, 5),
        cache(3, `next-turbopack-Linux-${'c'.repeat(64)}`, 4),
      ).sort(),
    ).toEqual([1, 3])
  })

  test('what a stopped run compiled goes once its job saves a whole cache', () => {
    const progress = (id, day, job = 'cli') =>
      cache(id, `cargo-progress-${job}-v1-rust-1.98-Linux-X64-${'a'.repeat(64)}-4${id}-1`, day)
    const whole = (id, day) => cache(id, `v1-rust-1.98-cli-Linux-x64-06ef00ad-0a0b0c0${id}`, day)
    expect(deleted(progress(1, 3), whole(2, 4))).toEqual([1])
    expect(deleted(whole(1, 3), progress(2, 4), progress(3, 5))).toEqual([2])
    expect(deleted(progress(1, 3, 'example-plugin-rust'), whole(2, 4))).toEqual([])
  })

  test('one that is already gone does not keep the others', () => {
    const site = (id, day) => cache(id, `next-turbopack-Linux-${`${day}`.repeat(64)}`, day)
    expect(deleted(site(404, 3), site(1, 4), site(2, 5))).toEqual([404, 1])
  })

  test('a pull request and every other kind of cache are left alone', () => {
    expect(
      deleted(
        cache(1, 'v0-rust-1.98-clippy-Linux-x64-6ff13d87-916b436b', 3, 'refs/pull/1/merge'),
        cache(2, 'playwright-ubuntu26-1.64.0', 3),
        cache(3, 'playwright-ubuntu26-1.64.1', 4),
        cache(4, 'v0-rust-1.98-clippy-Linux-x64-6ff13d87-0a0b0c0d', 5),
      ),
    ).toEqual([])
  })

  test('only one job may delete a cache, and only on a push to main', () => {
    expect(workflow.match(/actions: write/g)).toHaveLength(1)
    const job = workflow.slice(
      workflow.indexOf('\n  older-caches:\n'),
      workflow.indexOf('\n  # The shard counts live'),
    )
    expect(job).toContain('actions: write')
    expect(job).toMatch(/if: .*github\.ref == 'refs\/heads\/main'/)
  })
})

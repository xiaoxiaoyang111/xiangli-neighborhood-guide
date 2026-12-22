import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const archive = resolve(process.argv[2] || 'release/xiangli-portfolio.tar.gz')
const checksum = archive + '.sha256'
if (existsSync(archive) || existsSync(checksum)) throw new Error('Choose a new archive filename for each release')

const files = [
  'deploy/compose.yml', 'deploy/app.yml', 'deploy/portfolio.yml', 'deploy/Caddyfile', 'deploy/nginx.portfolio.conf',
  'server/.dockerignore', 'server/Dockerfile', 'server/target/xiangli-server-0.1.0-SNAPSHOT.jar',
  'h5/.dockerignore', 'h5/Dockerfile', 'h5/nginx.conf', 'h5/dist',
  'agent/.dockerignore', 'agent/Dockerfile', 'agent/requirements.txt', 'agent/app.py',
  'scripts/portfolio-env.sh', 'scripts/portfolio-backup.sh', 'scripts/verify-portfolio.mjs',
  'docs/作品集上线.md', 'docs/D01-课程基线.md',
]
for (const file of files) {
  if (!existsSync(resolve(root, file))) throw new Error(`Missing ${file}. Build Java and H5 before packaging.`)
}
mkdirSync(dirname(archive), { recursive: true })
const result = spawnSync('tar', ['-czf', archive, '-C', root, ...files], { stdio: 'inherit' })
if (result.status !== 0) throw new Error('Release archive failed', { cause: result.error })
const hash = createHash('sha256')
for await (const chunk of createReadStream(archive)) hash.update(chunk)
const name = archive.split(/[\\/]/).at(-1)
writeFileSync(checksum, `${hash.digest('hex')}  ${name}\n`, { flag: 'wx' })
console.log(archive)
console.log(checksum)

// B站视频 AI 学习助手 —— CLI 入口
// 复用 Web 版后端模块（bili.js / whisper.js / llm.js），提供命令行分析能力。
// 用法：
//   node cli.js <B站链接|BV号> [--range-start 秒] [--range-end 秒] [--json] [--out 文件.md]
//   node cli.js --config             查看当前配置（隐藏 Key）
//   node cli.js --help               帮助
//
// 配置优先级：环境变量 > config.json > 默认值
//   BILI_LLM_BASE_URL / BILI_LLM_API_KEY / BILI_LLM_MODEL
//   BILI_ASR_BASE_URL / BILI_ASR_API_KEY / BILI_ASR_MODEL

import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import process from 'node:process'

const __dirname = dirname(fileURLToPath(import.meta.url))
const SCRIPT_DIR = __dirname
// Web 项目根目录（后端模块所在处）——可通过环境变量 BILI_WEB_PROJECT 覆盖
const WEB_PROJECT = process.env.BILI_WEB_PROJECT || 'D:/AI/AI训练演示/视频学习/B站视频AI学习助手'

// 校验 Web 项目模块可读（缺失时给出可操作的报错）
async function ensureWebProject() {
  const { access } = await import('node:fs/promises')
  try {
    await access(WEB_PROJECT + '/server/bili.js')
  } catch {
    throw new Error(
      `找不到 Web 项目后端模块：${WEB_PROJECT}\n` +
      '本 CLI 复用 B站视频AI学习助手 Web 版的 server 模块。\n' +
      '请设置环境变量 BILI_WEB_PROJECT 指向你的项目目录，例如：\n' +
      '  $env:BILI_WEB_PROJECT = "D:/AI/AI训练演示/视频学习/B站视频AI学习助手"'
    )
  }
}

const CONFIG_PATH = join(SCRIPT_DIR, 'config.json')
const DEFAULT_CONFIG = {
  llmBaseUrl: 'https://api.tu-zi.com/v1',
  llmApiKey: '',
  llmModel: 'gemini-2.5-flash-lite',
  asrBaseUrl: 'https://api.tu-zi.com/v1',
  asrApiKey: '',
  asrModel: 'whisper-large-v3-turbo',
}

function parseArgs(argv) {
  const args = [...argv]
  const out = { url: null, rangeStart: 0, rangeEnd: 0, json: false, outFile: null, metaOnly: false, localAsr: false }
  while (args.length) {
    const a = args.shift()
    if (a === '--json') out.json = true
    else if (a === '--range-start') out.rangeStart = Number(args.shift()) || 0
    else if (a === '--range-end') out.rangeEnd = Number(args.shift()) || 0
    else if (a === '--out') out.outFile = args.shift()
    else if (a === '--help' || a === '-h') out.help = true
    else if (a === '--config') out.showConfig = true
    else if (a === '--meta-only') out.metaOnly = true
    else if (a === '--local-asr') out.localAsr = true
    else if (!a.startsWith('-')) out.url = a
  }
  return out
}

async function loadConfig() {
  let file = {}
  try {
    file = JSON.parse(await readFile(CONFIG_PATH, 'utf8'))
  } catch {
    // 配置文件不存在时用默认值
  }
  const env = process.env
  return {
    llmBaseUrl: env.BILI_LLM_BASE_URL || file.llmBaseUrl || DEFAULT_CONFIG.llmBaseUrl,
    llmApiKey: env.BILI_LLM_API_KEY || file.llmApiKey || DEFAULT_CONFIG.llmApiKey,
    llmModel: env.BILI_LLM_MODEL || file.llmModel || DEFAULT_CONFIG.llmModel,
    asrBaseUrl: env.BILI_ASR_BASE_URL || file.asrBaseUrl || DEFAULT_CONFIG.asrBaseUrl,
    asrApiKey: env.BILI_ASR_API_KEY || file.asrApiKey || DEFAULT_CONFIG.asrApiKey,
    asrModel: env.BILI_ASR_MODEL || file.asrModel || DEFAULT_CONFIG.asrModel,
  }
}

// 动态 import Web 项目模块（读权限即可，无需写项目目录）
async function loadWebModules() {
  // 确保 yt-dlp 可被 bili.js 找到（优先用本 CLI 同目录/用户 bin 下的 yt-dlp）
  if (!process.env.YT_DLP_PATH) {
    const candidates = [
      join(SCRIPT_DIR, 'yt-dlp.exe'),
      join(process.env.USERPROFILE || '', '.local', 'bin', 'yt-dlp.exe'),
      join(process.env.USERPROFILE || '', 'bin', 'yt-dlp.exe'),
    ]
    for (const candidate of candidates) {
      try {
        await import('node:fs').then((fs) => fs.accessSync(candidate))
        process.env.YT_DLP_PATH = candidate
        break
      } catch {
        // 尝试下一个
      }
    }
  }
  const base = pathToFileURL(WEB_PROJECT + '/').href
  const bili = await import(base + 'server/bili.js')
  const whisper = await import(base + 'server/whisper.js')
  const util = await import(base + 'server/util.js')
  return { bili, whisper, util }
}

// LLM 整理：复用 llm.js 的 summarize（其内部 loadConfig 走 localStorage，Node 环境不可用，
// 因此这里改为直接调用其纯函数 + 自建 chat/completions 请求，结构与 llm.js 保持一致）
async function loadLlmPure() {
  const base = pathToFileURL(WEB_PROJECT + '/').href
  return await import(base + 'src/services/llm.js')
}

function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const pad = (n) => String(n).padStart(2, '0')
  if (h > 0) return `${pad(h)}:${pad(m)}:${pad(sec)}`
  return `${pad(m)}:${pad(sec)}`
}

function segmentsToText(segments) {
  return segments
    .map((s) => `[${formatTime(s.start)}-${formatTime(s.end)}] ${s.speaker_id}: ${s.text_raw}`)
    .join('\n')
}

function buildPrompt(segments, language) {
  const transcript = segmentsToText(segments)
  const langNote =
    language === 'English'
      ? 'The video is in English. Keep the clean transcript in English; outline/mindmap/ppt may use the same language as the transcript.'
      : '视频为中文，所有输出使用中文。'
  return `你是一个视频学习助手。下面是带时间戳的视频逐字稿。请严格基于内容整理，不得编造视频外信息。${langNote}

逐字稿：
${transcript}

请输出一个 JSON 对象，字段如下：
- outline_md: 学习纲要（Markdown，含章节、核心观点、例子、关键结论和时间戳）
- mindmap_md: Mermaid mindmap 源码（不含 \`\`\`mermaid 包裹，从 mindmap 开头）
- ppt_outline_md: PPT 大纲（Markdown，每页含标题、要点、引用时间段）
- summary: 一句话总结
- keywords: 关键词数组

只输出 JSON，不要额外说明文字。`
}

async function callChat({ baseUrl, apiKey, model }, messages, { jsonMode = false } = {}) {
  const body = { model, messages, temperature: 0.3 }
  if (jsonMode) body.response_format = { type: 'json_object' }
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`LLM API 返回 ${res.status}：${text.slice(0, 200) || res.statusText}`)
  }
  const data = await res.json()
  return { content: data.choices?.[0]?.message?.content || '', usage: data.usage || null }
}

async function summarizeWithApi(segments, config, language) {
  const llm = await loadLlmPure()
  const response = await callChat(
    { baseUrl: config.llmBaseUrl, apiKey: config.llmApiKey, model: config.llmModel },
    [
      { role: 'system', content: '你只输出合法 JSON。' },
      { role: 'user', content: buildPrompt(segments, language) },
    ],
    { jsonMode: true }
  )
  const parsed = llm.parseModelJson(response.content)
  return llm.normalizeLlmResult(parsed, { segments })
}

function maskKey(key) {
  if (!key) return '(未配置)'
  return key.length > 8 ? `${key.slice(0, 4)}...${key.slice(-4)}` : '***'
}

function printHelp() {
  console.log(`B站视频 AI 学习助手 CLI
用法：
  node cli.js <B站链接|BV号> [选项]

选项：
  --range-start 秒   开始时间（默认 0）
  --range-end 秒     结束时间（默认到结尾，单次最多 30 分钟）
  --meta-only        只获取视频元信息（标题/时长/UP，不下载不转写）
  --local-asr        使用本地 SenseVoice 免费转写（不调用云端 ASR）
  --json             输出 JSON 结构（含逐字稿片段）
  --out 文件路径     同时把 Markdown 结果写入文件
  --config           查看当前配置（隐藏 Key）
  --help             显示本帮助

示例：
  node cli.js https://www.bilibili.com/video/BV1xx411c7mD
  node cli.js BV1xx411c7mD --range-start 60 --range-end 300 --json

配置（config.json 或环境变量）：
  BILI_LLM_BASE_URL / BILI_LLM_API_KEY / BILI_LLM_MODEL
  BILI_ASR_BASE_URL / BILI_ASR_API_KEY / BILI_ASR_MODEL`)
}

function printTranscript(segments) {
  return segments
    .map((s) => `[${formatTime(s.start)}-${formatTime(s.end)}] ${s.text_raw}`)
    .join('\n')
}

// 本地 SenseVoice 转写：mp3 → wav → python local_asr.py → segments
// 免费、离线，不消耗任何 API 额度
async function transcribeLocalAsr(mp3Path, { rangeStart = 0 } = {}) {
  const { spawn } = await import('node:child_process')
  const { mkdtemp } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { promisify } = await import('node:util')
  const execFile = promisify(spawn)

  const dir = await mkdtemp(join(tmpdir(), 'local-asr-'))
  const wavPath = join(dir, 'audio.wav')

  // mp3 → 16kHz 单声道 wav（ffmpeg）
  await new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', [
      '-y', '-i', mp3Path,
      '-vn', '-ac', '1', '-ar', '16000',
      wavPath,
    ])
    let stderr = ''
    child.stderr.on('data', (d) => (stderr += d.toString()))
    child.on('error', (e) => reject(new Error(`无法启动 ffmpeg：${e.message}`)))
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg 转 wav 失败：${stderr.slice(-200)}`)))
  })

  const venvPython = join(SCRIPT_DIR, '.venv', 'Scripts', 'python.exe')
  const script = join(SCRIPT_DIR, 'local_asr.py')
  const result = await new Promise((resolve, reject) => {
    const child = spawn(venvPython, [script, wavPath, '--json'], { encoding: 'utf8' })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (d) => (stdout += d.toString()))
    child.stderr.on('data', (d) => (stderr += d.toString()))
    child.on('error', (e) => reject(new Error(`无法启动本地 ASR：${e.message}`)))
    child.on('close', (code) => {
      if (code !== 0) return reject(new Error(`本地 ASR 退出码 ${code}：${stderr.slice(-300)}`))
      resolve({ stdout, stderr })
    })
  })

  const { rm } = await import('node:fs/promises')
  await rm(dir, { recursive: true, force: true }).catch(() => {})

  let parsed
  try {
    parsed = JSON.parse(result.stdout.trim().split('\n').pop())
  } catch {
    throw new Error('本地 ASR 输出无法解析：' + result.stderr.slice(-200))
  }
  const segments = (parsed.segments || []).map((s, i) => ({
    segment_id: 's' + (i + 1),
    start: Math.round((s.start || 0) + rangeStart),
    end: Math.round((s.end || s.start || 0) + rangeStart),
    speaker_id: 'SPEAKER_00',
    text_raw: s.text || '',
    text_clean: s.text || '',
  }))
  return {
    segments,
    speakers: [{ speaker_id: 'SPEAKER_00', display_name: 'SPEAKER_00', colorIndex: 0 }],
  }
}

// 抖音 cookies（游客身份，yt-dlp 解析抖音必需；过期时用 cdp_dy_cookies.js 刷新）
function dyCookiesOpt() {
  const p = join(SCRIPT_DIR, 'dy_cookies.txt')
  return existsSync(p) ? { enabled: true, filePath: p } : { enabled: false }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help) {
    printHelp()
    return
  }
  const config = await loadConfig()
  if (opts.showConfig) {
    console.log('当前配置：')
    console.log(`  LLM Base: ${config.llmBaseUrl}  Model: ${config.llmModel}  Key: ${maskKey(config.llmApiKey)}`)
    console.log(`  ASR Base: ${config.asrBaseUrl}  Model: ${config.asrModel}  Key: ${maskKey(config.asrApiKey)}`)
    console.log(`  Web 项目: ${WEB_PROJECT}`)
    return
  }
  if (!opts.url) {
    console.error('请提供 B 站视频链接或 BV 号（--help 查看用法）')
    process.exit(1)
  }

  await ensureWebProject()

  const { bili, whisper, util } = await loadWebModules()
  const bvid = util.extractBvid(opts.url)
  const isWebVideo = !bvid // 抖音/其他网页视频走通用路径
  if (!bvid && !util.isDouyinUrl(opts.url)) {
    console.error('无法识别 B站 BV 号或受支持的视频链接（B站/抖音），请检查链接')
    process.exit(1)
  }

  // 1. 元信息
  console.error(`[1/4] 获取视频元信息：${bvid || opts.url}`)
  const meta = isWebVideo ? await bili.fetchWebMeta(opts.url, { cookies: dyCookiesOpt() }) : await bili.fetchMeta(opts.url)
  console.error(`  「${meta.title}」 时长 ${formatTime(meta.duration)}  UP: ${meta.uploader}`)

  if (opts.metaOnly) {
    const out = { ...meta, url: opts.url }
    console.log(opts.json ? JSON.stringify(out, null, 2) : `标题: ${meta.title}\n时长: ${formatTime(meta.duration)}\nUP: ${meta.uploader}\nID: ${meta.bvid || meta.videoId || ''}`)
    return
  }

  if (meta.duration > 30 * 60 && !(opts.rangeEnd > 0)) {
    console.error('视频超过 30 分钟，默认只处理前 30 分钟。可用 --range-start/--range-end 指定区间。')
    opts.rangeEnd = 30 * 60
  }

  // 2. 下载音频
  console.error('[2/4] 下载音频（yt-dlp）...')
  let dir = null
  try {
    const dl = isWebVideo
      ? await bili.downloadWebAudio(opts.url, {
          rangeStart: opts.rangeStart,
          rangeEnd: opts.rangeEnd,
          cookies: dyCookiesOpt(),
        })
      : await bili.downloadAudio(opts.url, {
          rangeStart: opts.rangeStart,
          rangeEnd: opts.rangeEnd,
        })
    dir = dl.dir

    // 3. ASR 转写
    if (opts.localAsr) {
      console.error('[3/4] 本地 SenseVoice 转写（免费离线）...')
      const { segments } = await transcribeLocalAsr(dl.filePath, { rangeStart: opts.rangeStart })
      console.error(`  转写完成：${segments.length} 段`)

      // 4. LLM 整理
      console.error('[4/4] LLM 整理纲要/脑图/PPT 大纲...')
      let result
      if (config.llmApiKey) {
        try {
          result = await summarizeWithApi(segments, config, 'zh')
        } catch (e) {
          console.error(`  LLM 整理失败（${e.message}），改用本地简版整理`)
          const llm = await loadLlmPure()
          result = llm.buildLocalSummaryFromSegments(segments, { language: 'zh' })
        }
      } else {
        console.error('  未配置 LLM Key，使用本地简版整理')
        const llm = await loadLlmPure()
        result = llm.buildLocalSummaryFromSegments(segments, { language: 'zh' })
      }

      const transcriptMd = printTranscript(segments)
      const header = [
        `# ${meta.title}`,
        ``,
        `> ${bvid ? 'BV' : '视频ID'}: ${bvid || meta.videoId || '-'} | 时长: ${formatTime(meta.duration)} | UP: ${meta.uploader}`,
        `> 分析时间: ${new Date().toLocaleString('zh-CN')}`,
        `> ASR: 本地 SenseVoice（免费离线）`,
        ``,
        `**一句话总结**：${result.summary || ''}`,
        ``,
        `**关键词**：${(result.keywords || []).join('、') || '-'}`,
        ``,
      ].join('\n')

      const md = [
        header,
        `## 学习纲要`,
        ``,
        result.outline_md || '（无）',
        ``,
        `## Mermaid 脑图`,
        ``,
        '```mermaid',
        result.mindmap_md || 'mindmap\n  root((视频学习笔记))',
        '```',
        ``,
        `## PPT 大纲`,
        ``,
        result.ppt_outline_md || '（无）',
        ``,
        `## 完整逐字稿`,
        ``,
        transcriptMd,
        ``,
      ].join('\n')

      if (opts.outFile) {
        await mkdir(dirname(opts.outFile), { recursive: true })
        await writeFile(opts.outFile, md, 'utf8')
        console.error(`结果已写入：${opts.outFile}`)
      }
      if (opts.json) {
        const json = { ...meta, summary: result, transcript: segments, asr: 'local-sensevoice' }
        console.log(JSON.stringify(json, null, 2))
      } else {
        console.log(md)
      }
      return
    }

    console.error('[3/4] 语音转写（Whisper）...')
    if (!config.asrApiKey) {
      console.error('未配置 ASR Key。请在 config.json 设置 asrApiKey，或用 BILI_ASR_API_KEY 环境变量。')
      process.exit(1)
    }
    const { segments } = await whisper.transcribeAudio(dl.filePath, {
      baseUrl: config.asrBaseUrl,
      apiKey: config.asrApiKey,
      model: config.asrModel,
      rangeStart: opts.rangeStart,
    })
    console.error(`  转写完成：${segments.length} 段`)

    // 4. LLM 整理
    console.error('[4/4] LLM 整理纲要/脑图/PPT 大纲...')
    let result
    if (config.llmApiKey) {
      try {
        result = await summarizeWithApi(segments, config, 'zh')
      } catch (e) {
        console.error(`  LLM 整理失败（${e.message}），改用本地简版整理`)
        const llm = await loadLlmPure()
        result = llm.buildLocalSummaryFromSegments(segments, { language: 'zh' })
      }
    } else {
      console.error('  未配置 LLM Key，使用本地简版整理')
      const llm = await loadLlmPure()
      result = llm.buildLocalSummaryFromSegments(segments, { language: 'zh' })
    }

    const transcriptMd = printTranscript(segments)
    const header = [
      `# ${meta.title}`,
      ``,
      `> ${bvid ? 'BV' : '视频ID'}: ${bvid || meta.videoId || '-'} | 时长: ${formatTime(meta.duration)} | UP: ${meta.uploader}`,
      `> 分析时间: ${new Date().toLocaleString('zh-CN')}`,
      ``,
      `**一句话总结**：${result.summary || ''}`,
      ``,
      `**关键词**：${(result.keywords || []).join('、') || '-'}`,
      ``,
    ].join('\n')

    const md = [
      header,
      `## 学习纲要`,
      ``,
      result.outline_md || '（无）',
      ``,
      `## Mermaid 脑图`,
      ``,
      '```mermaid',
      result.mindmap_md || 'mindmap\n  root((视频学习笔记))',
      '```',
      ``,
      `## PPT 大纲`,
      ``,
      result.ppt_outline_md || '（无）',
      ``,
      `## 完整逐字稿`,
      ``,
      transcriptMd,
      ``,
    ].join('\n')

    if (opts.outFile) {
      await mkdir(dirname(opts.outFile), { recursive: true })
      await writeFile(opts.outFile, md, 'utf8')
      console.error(`结果已写入：${opts.outFile}`)
    }

    if (opts.json) {
      const json = { ...meta, summary: result, transcript: segments }
      console.log(JSON.stringify(json, null, 2))
    } else {
      console.log(md)
    }
  } finally {
    if (dir) await bili.cleanup(dir).catch(() => {})
  }
}

main().catch((e) => {
  console.error(`\n处理失败：${e.message}`)
  process.exit(1)
})

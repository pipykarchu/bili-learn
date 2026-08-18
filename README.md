# BiliLearn — B站视频 AI 学习助手 CLI（免费方案）

把任意 B站视频链接变成**带时间戳逐字稿 + 学习纲要 + 思维导图 + PPT 大纲**。转写走本地 SenseVoice（免费、离线、不限次数），LLM 整理可配任何 OpenAI 兼容网关。

## 特性

- ✅ **零转写成本**：本地 SenseVoice int8 模型，中/英/日/韩/粤，CPU 即可跑，不消耗 API 额度
- ✅ **一键输出**：Markdown 学习笔记（总结 / 纲要 / Mermaid 脑图 / PPT 大纲 / 完整逐字稿）
- ✅ **区间处理**：`--range-start/--range-end` 只转写指定片段（单次 ≤30 分钟）
- ✅ **结构化输出**：`--json` 输出机器可读 JSON
- ✅ **AI 集成**：封装为 Hermes/Codex 等 agent 的 skill，对话中贴链接自动分析
- ✅ **可插拔 ASR**：不想要本地转写可配云端 Whisper API

## 快速开始

### 方式一：已有环境直接跑（推荐）

```powershell
# 前提：node ≥18、ffmpeg、yt-dlp（见 install.ps1）
node cli.js "https://www.bilibili.com/video/BV1GJ411x7h7" --local-asr
```

### 方式二：一键安装（新机器）

```powershell
# 1. 安装依赖：node / ffmpeg / yt-dlp / Python venv + SenseVoice 模型
powershell -ExecutionPolicy Bypass -File install.ps1

# 2. 配置 API Key（LLM 整理用，可选；不配则用本地简版整理）
#    编辑 config.json 或设置环境变量：
#    BILI_LLM_BASE_URL / BILI_LLM_API_KEY / BILI_LLM_MODEL

# 3. 分析视频
node cli.js "https://www.bilibili.com/video/BV1GJ411x7h7" --local-asr --out result.md
```

## 命令参考

```
node cli.js <B站链接|BV号> [选项]

选项：
  --local-asr        使用本地 SenseVoice 免费转写（默认推荐，不耗 API）
  --range-start 秒   开始时间（默认 0）
  --range-end 秒     结束时间（默认到结尾，单次最多 30 分钟）
  --meta-only        只获取视频元信息（标题/时长/UP，不下载不转写）
  --json             输出 JSON 结构（含逐字稿片段）
  --out 文件路径     同时把 Markdown 结果写入文件
  --config           查看当前配置（Key 打码）
  --help             帮助
```

示例：

```powershell
# 整段分析
node cli.js "https://www.bilibili.com/video/BV1GJ411x7h7" --local-asr --out note.md

# 只分析 1:00 - 5:00
node cli.js "BV1GJ411x7h7" --local-asr --range-start 60 --range-end 300 --json

# 只要元信息
node cli.js "https://b23.tv/xxxxx" --meta-only
```

## 配置

| 环境变量 | 说明 | 默认 |
|---|---|---|
| `BILI_LLM_BASE_URL` | LLM 整理网关 | `https://api.tu-zi.com/v1` |
| `BILI_LLM_API_KEY` | LLM Key | 空（本地简版整理） |
| `BILI_LLM_MODEL` | 整理模型 | `gemini-2.5-flash-lite` |
| `BILI_ASR_BASE_URL` | 云端 ASR（仅非 --local-asr 时用） | 同 LLM 网关 |
| `BILI_ASR_API_KEY` | 云端 ASR Key | 空 |
| `BILI_ASR_MODEL` | 云端 Whisper 模型 | `whisper-large-v3` |
| `BILI_WEB_PROJECT` | Web 项目目录（复用其后端模块） | `D:/AI/AI训练演示/视频学习/B站视频AI学习助手` |

## 目录结构

```
bili-learn/
├── cli.js              # CLI 入口（Node ESM）
├── local_asr.py        # 本地 SenseVoice 转写脚本
├── config.json         # 本地配置（含 Key，勿提交！）
├── install.ps1         # 一键安装脚本
├── .venv/              # Python 虚拟环境（sherpa-onnx + numpy）
└── models/             # SenseVoice int8 模型（~230MB）
    └── sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09/
```

## 接入 AI Agent

### Hermes（推荐）

已提供 skill `bilibili-video-analysis`：对话中贴出 B站链接即自动路由调用本 CLI。

### 其他 Agent（Codex / Claude Code / Cursor）

在项目 `AGENTS.md` 或系统提示中加入：

```markdown
当用户提供 B站/bilibili 视频链接并要求分析时，执行：
node <安装目录>/cli.js "<链接>" --local-asr
将输出文件中的总结/纲要/脑图/PPT大纲呈现给用户。
```

## 原理与依赖

```
B站链接 → yt-dlp 下载音频(bestaudio)
        → (可选) ffmpeg 裁剪区间
        → 本地 SenseVoice int8 (sherpa-onnx, CPU)
        → segments [{start,end,text}]
        → LLM 整理 (OpenAI 兼容 /chat/completions, json_mode)
        → Markdown 笔记 / JSON
```

依赖：
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) — 音频下载（B站/CDN/直播回放）
- [ffmpeg](https://ffmpeg.org/) — 音频格式转换与裁剪
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) + [SenseVoice](https://github.com/FunAudioLLM/SenseVoice) — 本地 ASR
- Node.js ≥18（内置 fetch）

## 已知限制

- 单次处理区间 ≤30 分钟（与 Web 版一致）；超长视频需分段
- 英文歌曲/重口音转写质量一般（SenseVoice 中文效果最佳）
- B站视频需公开可访问；登录态内容可用 `--cookies-from-browser` 扩展（当前 CLI 未暴露，可加参数）
- 转写在 CPU 上约 0.5-1x 实时（3 分钟音频 ~3 秒处理，30 分钟 ~30-60 秒）

## License

MIT

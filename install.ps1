# BiliLearn 一键安装脚本（Windows）
# 安装: node / ffmpeg / yt-dlp / Python venv + SenseVoice int8 模型
# 用法: powershell -ExecutionPolicy Bypass -File install.ps1
$ErrorActionPreference = "Stop"
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "=== BiliLearn 一键安装 ===" -ForegroundColor Cyan

# 1. Node.js
Write-Host "[1/5] 检查 Node.js..."
try { $nodeVer = node --version } catch { $nodeVer = "" }
if ($nodeVer) { Write-Host "  已安装: $nodeVer" }
else {
    Write-Host "  未安装，请先安装 Node.js LTS: https://nodejs.org/" -ForegroundColor Yellow
    Write-Host "  安装后重新运行本脚本。"
    exit 1
}

# 2. ffmpeg
Write-Host "[2/5] 检查 ffmpeg..."
try { $ffVer = ffmpeg -version 2>&1 | Select-Object -First 1 } catch { $ffVer = "" }
if ($ffVer) { Write-Host "  已安装: $($ffVer.ToString().Split(' ')[2])" }
else {
    Write-Host "  未安装，尝试 winget 安装..."
    try {
        winget install --id Gyan.FFmpeg -e --accept-source-agreements --accept-package-agreements
        $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
        Write-Host "  ffmpeg 安装完成，请重开终端后重新运行本脚本。" -ForegroundColor Yellow
        exit 0
    } catch {
        Write-Host "  winget 安装失败，请手动安装: https://ffmpeg.org/" -ForegroundColor Red
        exit 1
    }
}

# 3. yt-dlp（下载到本目录 bin/）
Write-Host "[3/5] 检查 yt-dlp..."
$ytdlpPath = Join-Path $Here "yt-dlp.exe"
if (-not (Test-Path $ytdlpPath)) {
    Write-Host "  下载 yt-dlp（约 18MB）..."
    try {
        Invoke-WebRequest -Uri "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe" -OutFile $ytdlpPath -UseBasicParsing -TimeoutSec 120
    } catch {
        Write-Host "  GitHub 下载失败，尝试镜像 ghproxy.net..."
        Invoke-WebRequest -Uri "https://ghproxy.net/https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe" -OutFile $ytdlpPath -UseBasicParsing -TimeoutSec 300
    }
    Write-Host "  完成: $((Get-Item $ytdlpPath).Length / 1MB) MB"
} else {
    Write-Host "  已存在"
}

# 4. Python venv + sherpa-onnx
Write-Host "[4/5] 创建 Python 虚拟环境 (sherpa-onnx)..."
$venvDir = Join-Path $Here ".venv"
if (-not (Test-Path (Join-Path $venvDir "Scripts\python.exe"))) {
    $py = "python"
    try { & $py --version | Out-Null } catch { $py = "py" }
    if (-not (Test-Path (Join-Path $Here "uv.exe"))) {
        # 有 uv 用 uv（更快）
        try { $uvVer = uv --version 2>&1 } catch { $uvVer = "" }
        if ($uvVer) {
            uv venv $venvDir --python 3.11
            uv pip install --python (Join-Path $venvDir "Scripts\python.exe") sherpa-onnx numpy
        } else {
            & $py -m venv $venvDir
            & (Join-Path $venvDir "Scripts\python.exe") -m pip install --upgrade pip
            & (Join-Path $venvDir "Scripts\python.exe") -m pip install sherpa-onnx numpy
        }
    }
} else {
    Write-Host "  已存在"
}

# 5. SenseVoice int8 模型（约 230MB）
Write-Host "[5/5] 下载 SenseVoice int8 模型（约 230MB）..."
$modelDir = Join-Path $Here "models\sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09"
$modelFile = Join-Path $modelDir "model.int8.onnx"
if (-not (Test-Path $modelFile)) {
    New-Item -ItemType Directory -Path $modelDir -Force | Out-Null
    $pkg = Join-Path $Here "sense-voice-int8.tar.bz2"
    Write-Host "  从 GitHub 下载..."
    try {
        Invoke-WebRequest -Uri "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09.tar.bz2" -OutFile $pkg -UseBasicParsing -TimeoutSec 500
    } catch {
        Write-Host "  直连失败，尝试 ghproxy.net 镜像..."
        Invoke-WebRequest -Uri "https://ghproxy.net/https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09.tar.bz2" -OutFile $pkg -UseBasicParsing -TimeoutSec 500
    }
    # 用 Python 解压（tar bz2）
    & (Join-Path $venvDir "Scripts\python.exe") -c "import tarfile; tarfile.open(r'$pkg','r:bz2').extractall(r'$Here\models')"
    Remove-Item $pkg -Force
} else {
    Write-Host "  已存在"
}

Write-Host ""
Write-Host "=== 安装完成！ ===" -ForegroundColor Green
Write-Host "测试:"
Write-Host "  node `"$(Join-Path $Here 'cli.js')`" `"BV1GJ411x7h7`" --meta-only"
Write-Host "完整分析:"
Write-Host "  node `"$(Join-Path $Here 'cli.js')`" `"https://www.bilibili.com/video/BV1GJ411x7h7`" --local-asr --out note.md"

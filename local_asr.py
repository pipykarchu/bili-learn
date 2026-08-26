# 本地 ASR 转写脚本（sherpa-onnx + SenseVoice int8）—— 免费、离线
# 用法: python local_asr.py <音频文件> [--lang zh] [--json]
# 输出: JSON {segments: [{start, end, text}], language}
import argparse
import json
import os
import sys
import time

# Windows 控制台默认 GBK，强制 UTF-8 输出
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")

def load_recognizer(model_dir):
    import sherpa_onnx
    return sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=model_dir + "/model.int8.onnx",
        tokens=model_dir + "/tokens.txt",
        num_threads=4,
        sample_rate=16000,
        feature_dim=80,
        decoding_method="greedy_search",
        provider="cpu",
        language="auto",
        use_itn=True,
    )

def transcribe_file(recognizer, wav_path, language="auto"):
    import wave
    import numpy as np
    with wave.open(wav_path, "rb") as wf:
        sample_rate = wf.getframerate()
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)
    if sampwidth != 2:
        raise ValueError(f"仅支持 16-bit PCM WAV，当前采样宽度: {sampwidth}")

    samples = np.frombuffer(raw, dtype=np.int16)
    if channels > 1:
        samples = samples[:: channels]

    # 分块处理（每 20 秒一块，带 1 秒重叠避免断词）
    chunk_sec = 20
    overlap_sec = 1
    chunk_len = chunk_sec * sample_rate
    overlap_len = overlap_sec * sample_rate

    segments = []
    pos = 0
    while pos < len(samples):
        end = min(pos + chunk_len, len(samples))
        chunk = samples[pos:end]
        # 补零到整块长度（最后一块）
        if len(chunk) < chunk_len:
            chunk = np.pad(chunk, (0, chunk_len - len(chunk)))
        stream = recognizer.create_stream()
        stream.accept_waveform(sample_rate, chunk.astype(np.float32) / 32768.0)
        recognizer.decode_stream(stream)
        text = stream.result.text.strip()
        if text:
            segments.append({
                "start": round(pos / sample_rate, 1),
                "end": round((end - overlap_len if end < len(samples) else len(samples)) / sample_rate, 1),
                "text": text,
            })
        if end >= len(samples):
            break
        pos = end - overlap_len

    return segments

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("audio", help="WAV 文件路径")
    parser.add_argument("--model-dir", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09"))
    parser.add_argument("--lang", default="auto")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    t0 = time.time()
    recognizer = load_recognizer(args.model_dir)
    print(f"[local-asr] 模型加载完成 ({time.time()-t0:.1f}s)", file=sys.stderr)

    t1 = time.time()
    segments = transcribe_file(recognizer, args.audio, args.lang)
    print(f"[local-asr] 转写完成: {len(segments)} 段, 耗时 {time.time()-t1:.1f}s", file=sys.stderr)

    if args.json:
        print(json.dumps({"segments": segments}, ensure_ascii=False))
    else:
        for s in segments:
            print(f"[{s['start']:.0f}s-{s['end']:.0f}s] {s['text']}")

if __name__ == "__main__":
    main()

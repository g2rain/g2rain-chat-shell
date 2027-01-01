/**
 * 语音输入录音：浏览器录制 → 解码重采样 → 16 kHz 单声道 16-bit WAV。
 *
 * 各浏览器录出的封装不同（Chrome 为 WebM，Safari 为 MP4），识别接口不支持 WebM，统一转成 WAV 再上传。
 */

import { ref, type Ref } from 'vue'
import { VOICE_MAX_SECONDS, VOICE_SAMPLE_RATE } from './constants'

export type VoiceErrorReason = 'UNSUPPORTED' | 'DENIED' | 'NO_DEVICE' | 'FAILED'

export class VoiceError extends Error {
  constructor(readonly reason: VoiceErrorReason) {
    super(reason)
    this.name = 'VoiceError'
  }
}

/** 低于该时长视为误触 */
const MIN_SECONDS = 0.5
const WAV_HEADER_BYTES = 44

export interface VoiceRecorder {
  recording: Ref<boolean>
  /** 已录整秒数 */
  seconds: Ref<number>
  start: () => Promise<void>
  /** 结束录音；太短时返回 null */
  stop: () => Promise<File | null>
  /** 放弃录音并释放麦克风 */
  cancel: () => void
}

/** @param onLimit 录到时长上限时回调，由调用方执行 stop */
export function useVoiceRecorder(onLimit: () => void): VoiceRecorder {
  const recording = ref(false)
  const seconds = ref(0)
  let recorder: MediaRecorder | null = null
  let stream: MediaStream | null = null
  let chunks: Blob[] = []
  let timer: number | undefined
  /** 每次开始或放弃都递增：等待授权期间被放弃时，拿到的麦克风要立即释放 */
  let session = 0

  function release(): void {
    window.clearInterval(timer)
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
    recorder = null
    recording.value = false
  }

  async function start(): Promise<void> {
    if (recording.value) return
    // 非 HTTPS 页面没有 mediaDevices
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new VoiceError('UNSUPPORTED')
    }
    const current = ++session
    let media: MediaStream
    try {
      media = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
    } catch (error) {
      throw new VoiceError(reasonOf(error))
    }
    if (current !== session) {
      media.getTracks().forEach((track) => track.stop())
      return
    }
    stream = media
    chunks = []
    try {
      recorder = new MediaRecorder(media)
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data)
      }
      recorder.start()
    } catch {
      release()
      throw new VoiceError('FAILED')
    }
    seconds.value = 0
    recording.value = true
    const startedAt = Date.now()
    timer = window.setInterval(() => {
      seconds.value = Math.min(VOICE_MAX_SECONDS, Math.floor((Date.now() - startedAt) / 1000))
      if (seconds.value >= VOICE_MAX_SECONDS) {
        window.clearInterval(timer)
        onLimit()
      }
    }, 200)
  }

  async function stop(): Promise<File | null> {
    const active = recorder
    if (!active) return null
    try {
      // 麦克风被拔掉或系统收回时，录音已自行停止，不会再触发 stop 事件
      if (active.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          active.onstop = () => resolve()
          active.stop()
        })
      }
    } finally {
      // 等待期间被放弃并重新开始时，不能释放新的录音
      if (recorder === active) release()
    }
    const recorded = new Blob(chunks, { type: active.mimeType })
    chunks = []
    if (!recorded.size) return null
    let samples: Float32Array
    try {
      samples = await toMono(await recorded.arrayBuffer())
    } catch {
      throw new VoiceError('FAILED')
    }
    if (samples.length < MIN_SECONDS * VOICE_SAMPLE_RATE) return null
    const limited = samples.subarray(0, VOICE_MAX_SECONDS * VOICE_SAMPLE_RATE)
    return new File([encodeWav(limited)], `voice-${Date.now()}.wav`, { type: 'audio/wav' })
  }

  function cancel(): void {
    session++
    const active = recorder
    if (active && active.state !== 'inactive') {
      active.ondataavailable = null
      active.stop()
    }
    chunks = []
    release()
  }

  return { recording, seconds, start, stop, cancel }
}

function reasonOf(error: unknown): VoiceErrorReason {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'DENIED'
  if (name === 'NotFoundError') return 'NO_DEVICE'
  return 'FAILED'
}

/** 解码时由离线上下文重采样到目标采样率，再把多声道取平均 */
async function toMono(data: ArrayBuffer): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 1, VOICE_SAMPLE_RATE)
  const buffer = await context.decodeAudioData(data)
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0)
  const mono = new Float32Array(buffer.length)
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const source = buffer.getChannelData(channel)
    for (let i = 0; i < mono.length; i++) mono[i] += source[i] / buffer.numberOfChannels
  }
  return mono
}

/** 16-bit 单声道小端 WAV */
export function encodeWav(samples: Float32Array): ArrayBuffer {
  const dataBytes = samples.length * 2
  const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes)
  const view = new DataView(buffer)
  const ascii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  view.setUint32(4, WAV_HEADER_BYTES - 8 + dataBytes, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, VOICE_SAMPLE_RATE, true)
  view.setUint32(28, VOICE_SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, dataBytes, true)
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(WAV_HEADER_BYTES + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }
  return buffer
}

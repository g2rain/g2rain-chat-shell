/** 每轮附件上限（与 runtime media.max-attachments-per-turn 缺省一致） */
export const MAX_ATTACHMENTS_PER_TURN = 4

/** 单段语音输入时长上限（秒）；16k WAV 约 0.92MB，须小于 runtime media.max-audio-size */
export const VOICE_MAX_SECONDS = 30

/** 语音识别要求的采样率 */
export const VOICE_SAMPLE_RATE = 16_000

/** 直接上传上限（与 basis max-size 缺省 10MB 一致）；超过走分片 */
export const DIRECT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024

/** 生成中附件轮询间隔（缺省 10s） */
export const ATTACHMENT_POLL_INTERVAL_MS = 10_000

/** 授权链接缓存时长（与 basis link-ttl 缺省 1h 一致） */
export const FILE_LINK_TTL_MS = 60 * 60 * 1000

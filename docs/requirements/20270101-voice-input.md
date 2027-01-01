# 语音输入

- 状态：待联调
- 范围：chat-shell 输入框录音、识别回填、随消息保存与回放；依赖 model-nexus 与 agent-runtime 的语音识别接口
- Context Path / applicationCode：`/chat` / `g2rain-chat-shell`（不变）
- 布局、Workspace、子应用契约、SSO / Token：无影响

## 1. 流程

1. 点麦克风开始录音，单段最长 30 秒，到时自动结束；可取消。
2. 录音在浏览器内转成 16 kHz 单声道 16-bit WAV，经 `POST /basis/file_object/upload` 上传得到 `fileId`。
3. `POST /harness/chat/transcription?fileId=` 返回文本，追加到输入框，由用户确认或修改后再发送，不自动发送。
4. 发送时 `fileIds` 带上录音，消息附件类型为 `AUDIO`；历史消息可播放。录音只供回放，不交给模型。

## 2. 规则

- 录音与图片、视频合计每轮最多 4 个附件；只有录音、没有文字时不能发送。
- 未发送就移除的录音会尝试删除；没有删除权限或失败时由文件库到期清理。
- 已发送的录音按文件库暂存规则保留（缺省 30 天），删除会话不删除录音；到期后文字仍在，播放处提示已过期。
- 麦克风只在 HTTPS 或 localhost 页面可用。

## 3. 上线前配置

- 页面元素 `chat:voice` 登记并授权，否则按钮不显示。
- 接口 `POST /chat/transcription`（`G2RAIN_HARNESS`）登记并授权给可用对话的控制单元；文件上传、取链接沿用现有授权。
- 模型目录新增 `ASR` 类型的千帆模型，见 model-nexus `docs/operations/configuration.md`。
- 字典与文案已写入 Infra 初始化脚本末尾的“语音识别”一段；已有环境须单独执行这一段。未执行时文案使用代码中的中文缺省值，但模型配置页选不到 `ASR`。

| key | 中文 | English | 日本語 |
|---|---|---|---|
| `CS_CHAT_VOICE_INPUT` | 语音输入 | Voice input | 音声入力 |
| `CS_CHAT_VOICE` | 语音 | Voice | 音声 |
| `CS_CHAT_VOICE_LISTENING` | 正在听，请说话 | Listening, please speak | 聞いています。お話しください |
| `CS_CHAT_VOICE_DONE` | 说完了 | Done | 完了 |
| `CS_CHAT_VOICE_RECOGNIZING` | 正在识别… | Transcribing… | 認識中… |
| `CS_CHAT_VOICE_EMPTY` | 没有听清，请再说一次 | Didn't catch that, please try again | 聞き取れませんでした。もう一度お話しください |
| `CS_CHAT_VOICE_RECOGNIZE_FAIL` | 识别失败 | Transcription failed | 認識に失敗しました |
| `CS_CHAT_VOICE_DENIED` | 没有麦克风权限，请在浏览器或手机设置里允许使用麦克风 | Microphone access is blocked. Allow it in your browser or phone settings | マイクの使用が許可されていません。ブラウザまたは端末の設定で許可してください |
| `CS_CHAT_VOICE_NO_DEVICE` | 没有找到麦克风 | No microphone found | マイクが見つかりません |
| `CS_CHAT_VOICE_UNSUPPORTED` | 当前浏览器或网址不支持录音 | Recording isn't supported in this browser or on this address | このブラウザまたはアドレスでは録音できません |
| `CS_CHAT_VOICE_FAIL` | 录音失败，请重试 | Recording failed, please try again | 録音に失敗しました。もう一度お試しください |
| `CS_CHAT_VOICE_PLAY` | 播放录音 | Play recording | 録音を再生 |
| `CS_CHAT_VOICE_EXPIRED` | 录音已过期 | Recording expired | 録音の保存期限が切れました |

## 4. 验收

- `npm run build` 通过。
- Chrome、Safari（含 iOS）：录音、识别、修改后发送、刷新后回放。
- 拒绝麦克风权限、30 秒自动结束、无人声、识别失败后重试。

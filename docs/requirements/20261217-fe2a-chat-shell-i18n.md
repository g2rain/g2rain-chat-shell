# FE2a chat-shell 新增 i18n（infra 种子）

| key | 中文 | English | 日本語 |
|---|---|---|---|
| `CS_SCH_TITLE` | 定时任务 | Scheduled tasks | スケジュール |
| `CS_SCH_BTN_CREATE` | 新建任务 | New task | 新規タスク |
| `CS_SCH_EDIT_TITLE` | 编辑任务 | Edit task | タスク編集 |
| `CS_SCH_EMPTY` | 暂无定时任务 | No scheduled tasks | スケジュールがありません |
| `CS_SCH_WRITE_HINT` | 该任务涉及的写操作会自动执行，不再逐次确认 | Write actions for this task run automatically without confirmation | このタスクの書き込み操作は自動実行され、都度確認しません |
| `CS_SCH_NEXT` | 下次执行 | Next run | 次回実行 |
| `CS_SCH_LAST_RESULT` | 最近结果 | Latest result | 直近の結果 |
| `CS_SCH_BTN_PAUSE` | 暂停 | Pause | 一時停止 |
| `CS_SCH_BTN_RESUME` | 恢复 | Resume | 再開 |
| `CS_SCH_BTN_RUN_NOW` | 立即执行 | Run now | 今すぐ実行 |
| `CS_SCH_BTN_RUNS` | 执行记录 | Run history | 実行履歴 |
| `CS_SCH_AGENT_PH` | 请选择数字员工 | Select an agent | デジタル社員を選択 |
| `CS_SCH_FIELD_NAME` | 名称 | Name | 名前 |
| `CS_SCH_FIELD_PROMPT` | 发给数字员工的内容 | Message to the agent | デジタル社員への内容 |
| `CS_SCH_FIELD_FREQ` | 周期 | Schedule | 周期 |
| `CS_SCH_FIELD_RUN_AT` | 执行时间 | Run at | 実行時刻 |
| `CS_SCH_FIELD_WEEKDAY` | 每周几 | Day of week | 曜日 |
| `CS_SCH_FIELD_MONTH_DAY` | 每月几号 | Day of month | 日付 |
| `CS_SCH_FIELD_TIME` | 时间 | Time | 時刻 |
| `CS_SCH_FREQ_ONCE` | 仅一次 | Once | 一度だけ |
| `CS_SCH_FREQ_DAILY` | 每天 | Daily | 毎日 |
| `CS_SCH_FREQ_WEEKLY` | 每周 | Weekly | 毎週 |
| `CS_SCH_FREQ_MONTHLY` | 每月 | Monthly | 毎月 |
| `CS_SCH_WEEK_SUN` | 周日 | Sunday | 日曜 |
| `CS_SCH_WEEK_MON` | 周一 | Monday | 月曜 |
| `CS_SCH_WEEK_TUE` | 周二 | Tuesday | 火曜 |
| `CS_SCH_WEEK_WED` | 周三 | Wednesday | 水曜 |
| `CS_SCH_WEEK_THU` | 周四 | Thursday | 木曜 |
| `CS_SCH_WEEK_FRI` | 周五 | Friday | 金曜 |
| `CS_SCH_WEEK_SAT` | 周六 | Saturday | 土曜 |
| `CS_SCH_CYCLE_ONCE_AT` | 仅一次 · {at} | Once · {at} | 一度だけ · {at} |
| `CS_SCH_CYCLE_DAILY_AT` | 每天 {time} | Daily at {time} | 毎日 {time} |
| `CS_SCH_CYCLE_WEEKLY_AT` | 每{day} {time} | Every {day} at {time} | 毎{day} {time} |
| `CS_SCH_CYCLE_MONTHLY_AT` | 每月 {day} 号 {time} | Monthly on day {day} at {time} | 毎月 {day} 日 {time} |
| `CS_SCH_STATUS_ACTIVE` | 启用 | Active | 有効 |
| `CS_SCH_STATUS_PAUSED` | 已暂停 | Paused | 一時停止中 |
| `CS_SCH_STATUS_ENDED` | 已结束 | Ended | 終了 |
| `CS_SCH_RUN_RUNNING` | 执行中 | Running | 実行中 |
| `CS_SCH_RUN_DONE` | 已完成 | Done | 完了 |
| `CS_SCH_RUN_WAITING` | 待你确认 | Waiting for your confirmation | 確認待ち |
| `CS_SCH_RUN_FAILED` | 失败 | Failed | 失敗 |
| `CS_SCH_RUN_SKIPPED` | 已跳过 | Skipped | スキップ |
| `CS_SCH_RUNS_TITLE` | 执行记录 · {name} | Run history · {name} | 実行履歴 · {name} |
| `CS_SCH_RUNS_EMPTY` | 暂无执行记录 | No run history | 実行履歴がありません |
| `CS_SCH_RUN_STARTED` | 开始 | Started | 開始 |
| `CS_SCH_RUN_ENDED` | 结束 | Ended | 終了 |
| `CS_SCH_OPEN_CONV` | 打开会话 | Open conversation | 会話を開く |
| `CS_SCH_FORM_REQUIRED` | 请填写数字员工、名称与内容 | Please fill in agent, name, and content | デジタル社員・名前・内容を入力してください |
| `CS_SCH_DELETE_CONFIRM` | 确定删除定时任务「{name}」吗？ | Delete scheduled task "{name}"? | スケジュール「{name}」を削除しますか？ |
| `CS_SCH_DELETE_TITLE` | 删除定时任务 | Delete scheduled task | スケジュール削除 |
| `CS_SCH_RUN_NOW_OK` | 已受理，稍后可在执行记录中查看 | Accepted; check run history shortly | 受付済み。実行履歴で確認できます |
| `CS_SCH_SKIP_OVERLAP` | 上次未结束 | Previous run still active | 前回が未完了 |
| `CS_SCH_SKIP_MISSED` | 错过执行时间 | Missed the scheduled time | 実行時刻を逃しました |
| `CS_CHAT_UPLOAD` | 上传图片 / 视频 | Upload image / video | 画像 / 動画をアップロード |
| `CS_CHAT_UPLOAD_LIMIT` | 每轮最多上传 {max} 个附件 | Up to {max} attachments per turn | 1 ターンあたり最大 {max} 件 |
| `CS_CHAT_UPLOAD_TYPE` | 仅支持图片或视频 | Only images or videos are supported | 画像または動画のみ対応 |
| `CS_CHAT_UPLOAD_FAIL` | 上传失败 | Upload failed | アップロードに失敗しました |
| `CS_CHAT_MEDIA_GENERATING` | 生成中 | Generating | 生成中 |
| `CS_CHAT_MEDIA_FAILED` | 生成失败 | Generation failed | 生成に失敗しました |
| `CS_CHAT_MEDIA_LOADING` | 加载中… | Loading… | 読み込み中… |
| `CS_CHAT_MEDIA_IMAGE` | 图片 | Image | 画像 |

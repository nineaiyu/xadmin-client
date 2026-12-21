/**
 * 聊天附件共享类型（宿主核心与消息扩展共用的稳定契约）。
 *
 * WS 协议（`src/utils/websocket/protocol.ts`）与消息扩展
 * （`src/extensions/message/api/chat`）都从这里复用，避免核心反向依赖扩展目录；
 * 扩展内原有导入经 re-export 保持兼容。
 */

/** 附件（图片 / 文件消息）：取件地址由服务端按消息主键派生（受鉴权） */
export interface ChatAttachment {
  pk: string;
  filename: string;
  filesize: number;
  mime_type: string;
  category: string;
  /** image 与在线预览判定同口径；video/audio 与上传分类同口径（音视频消息）；file 为附件下载语义 */
  kind: "image" | "video" | "audio" | "file";
  /** 受鉴权取件地址（图片 img / 音视频 inline / 文件下载共用；撤回或附件被清理后为空） */
  url: string;
  /** 附件记录已失效（服务端外键置空 / 消息已撤回） */
  missing: boolean;
}

/** 附件消息上传种类（与服务端 UPLOAD_KINDS 同源；file 对实际种类不限） */
export type ChatAttachmentKind = "image" | "video" | "audio" | "file";

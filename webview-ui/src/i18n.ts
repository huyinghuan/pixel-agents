/**
 * Lightweight client-side i18n (`en` | `zh-CN`).
 *
 * Defaults automatically to `zh-CN` when the browser's `navigator.language`
 * starts with `zh` (and `en` otherwise, keeping Node/CI tests deterministic).
 * Persisted per browser in `localStorage` and switchable live from both
 * Read-Only Preferences and Settings → General.
 */

import { useSyncExternalStore } from 'react';

import { LOCALE_STORAGE_KEY } from './constants.js';
import type { MoodSetting } from './music/moods.js';

export type Locale = 'en' | 'zh-CN';

export const LOCALE_OPTIONS: ReadonlyArray<{ value: Locale; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'zh-CN', label: '中文' },
];

function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'zh-CN';
}

function detectBrowserLocale(): Locale {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
      if (navigator.language.toLowerCase().startsWith('zh')) return 'zh-CN';
    }
  } catch {
    // ignore
  }
  return 'en';
}

function loadStoredLocale(): Locale {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isLocale(saved)) return saved;
    }
  } catch {
    // ignore
  }
  return detectBrowserLocale();
}

let locale: Locale = loadStoredLocale();
const listeners = new Set<() => void>();

export function currentLocale(): Locale {
  return locale;
}

export function setLocale(next: Locale): void {
  if (!isLocale(next) || next === locale) return;
  locale = next;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    }
  } catch {
    // ignore
  }
  for (const listener of listeners) listener();
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, currentLocale);
}

/** Tests only: reset to a specific locale (default `'en'`) and clear storage. */
export function resetLocaleForTests(next: Locale = 'en'): void {
  locale = next;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LOCALE_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  for (const listener of listeners) listener();
}

// ── Activity / Tool status translation ──────────────────────

const EXACT_ACTIVITY_ZH: Readonly<Record<string, string>> = {
  Working: '工作中',
  Idle: '空闲中',
  'Needs approval': '等待审批',
  'Waiting for input': '等待输入',
  'Waiting for your answer': '等待你的回复',
  Subtask: '子任务',
  'Running subtask': '执行子任务',
  'Searching files': '查找文件',
  'Searching code': '搜索代码',
  'Fetching web content': '获取网页内容',
  'Searching the web': '网页搜索',
  'Searching web': '网页搜索',
  Planning: '制定计划中',
  'Editing notebook': '编辑 Notebook',
  'Creating team': '创建团队',
  'Sending message': '发送消息',
};

const TOOL_NAME_ZH: Readonly<Record<string, string>> = {
  bash: '执行命令',
  shell: '执行命令',
  shell_command: '执行命令',
  exec: '执行命令',
  exec_command: '执行命令',
  run_command: '执行命令',
  terminal: '执行命令',
  read: '读取文件',
  read_file: '读取文件',
  view_image: '查看图片',
  edit: '修改代码',
  edit_file: '修改代码',
  apply_patch: '修改代码',
  patch: '修改代码',
  write: '写入文件',
  write_file: '写入文件',
  grep: '搜索代码',
  search: '搜索代码',
  ripgrep: '搜索代码',
  glob: '查找文件',
  find: '查找文件',
  list: '浏览目录',
  webfetch: '获取网页',
  web_fetch: '获取网页',
  websearch: '网页搜索',
  web_search: '网页搜索',
  task: '执行子任务',
  agent: '执行子任务',
  subtask: '执行子任务',
  todowrite: '更新任务列表',
  todoread: '查看任务列表',
  tool: '调用工具',
};

function translateToolAction(toolName: string): string {
  const key = toolName.trim().toLowerCase();
  return TOOL_NAME_ZH[key] ?? toolName;
}

/** Localize an agent's activity / tool status line for display. */
export function localizeActivity(text: string, loc: Locale = locale): string {
  if (loc !== 'zh-CN' || !text) return text;
  const exact = EXACT_ACTIVITY_ZH[text];
  if (exact) return exact;

  // Codex / OpenCode observed tool labels: "Codex: Bash", "OpenCode: Edit", etc.
  const providerMatch = /^(Codex|OpenCode):\s*(.+)$/.exec(text);
  if (providerMatch) {
    const [, provider, tool] = providerMatch;
    return `${provider} · ${translateToolAction(tool)}`;
  }

  // Claude Code formatted tool statuses
  if (text.startsWith('Reading ')) return `读取 ${text.slice('Reading '.length)}`;
  if (text.startsWith('Editing ')) return `编辑 ${text.slice('Editing '.length)}`;
  if (text.startsWith('Writing ')) return `写入 ${text.slice('Writing '.length)}`;
  if (text.startsWith('Running: ')) return `执行: ${text.slice('Running: '.length)}`;
  if (text.startsWith('Subtask: ')) return `子任务: ${text.slice('Subtask: '.length)}`;
  if (text.startsWith('Creating team: '))
    return `创建团队: ${text.slice('Creating team: '.length)}`;
  if (text.startsWith('Using ')) return `使用 ${text.slice('Using '.length)}`;

  return text;
}

// ── Mood sub-tag & role translation ─────────────────────────

const MOOD_TAG_ZH: Readonly<Record<string, string>> = {
  'Smashing keyboard!': '正在砸键盘！',
  'Catching breath...': '喘口气中...',
  'Overheating!': '脑袋过热冒烟！',
  Exhausted: '累瘫了',
  Frustrated: '有点上头',
  'Running hot': '上下文快满了',
  'Dozing off...': '打瞌睡中...',
  'Phew!': '松了一口气！',
};

export function localizeMoodTag(text: string, loc: Locale = locale): string {
  if (loc !== 'zh-CN') return text;
  return MOOD_TAG_ZH[text] ?? text;
}

export function localizeTeamRole(text: string, loc: Locale = locale): string {
  if (loc !== 'zh-CN') return text;
  return text === 'LEAD' ? '队长' : text;
}

const RADIO_MOOD_ZH: Readonly<Record<MoodSetting, string>> = {
  auto: '自动',
  town: '小镇',
  route: '旅途',
  lab: '实验室',
  night: '夜晚',
  orbit: '轨道',
  rain: '雨天',
  dawn: '黎明',
  arcade: '街机',
};

export function localizeRadioMood(
  mood: MoodSetting,
  fallback: string,
  loc: Locale = locale,
): string {
  if (loc !== 'zh-CN') return fallback;
  return RADIO_MOOD_ZH[mood] ?? fallback;
}

const FURNITURE_TEXT_ZH: Readonly<Record<string, string>> = {
  Busy: '使用中',
  PC: '电脑',
  'Open terminal': '打开终端',
  'Shell · Home': '终端 · 主目录',
};

export function localizeFurnitureText(text: string, loc: Locale = locale): string {
  if (loc !== 'zh-CN' || !text) return text;
  const exact = FURNITURE_TEXT_ZH[text];
  if (exact) return exact;
  if (text.startsWith('Shell · ')) return `终端 · ${text.slice('Shell · '.length)}`;
  if (text.endsWith("'s PC")) return `${text.slice(0, -"'s PC".length)} 的电脑`;
  return text;
}

// ── UI string tables ────────────────────────────────────────

export interface UiStrings {
  viewOnly: string;
  close: string;
  closeAgent: string;
  closeShell: string;
  toolbar: {
    newAgent: string;
    launchAgent: string;
    terminalUnavailable: string;
    roster: string;
    hideRoster: string;
    rosterHint: string;
    layout: string;
    editLayout: string;
    settings: string;
  };
  mobileMenu: {
    menu: string;
    conversations: string;
    closeMenu: string;
    settings: string;
  };
  agentNumber: (id: number) => string;
  worktreeBranch: (branch: string) => string;
  contextLeftShort: (pct: number) => string;
  contextLeftDetail: (pct: number, usedK: string, maxK: string) => string;
  modelLabel: (model: string) => string;
  connection: {
    connecting: string;
    reconnecting: string;
    disconnected: string;
  };
  zoom: {
    zoomIn: string;
    zoomOut: string;
  };
  version: {
    seeWhatsNew: string;
    updatedTo: (ver: string) => string;
  };
  preferences: {
    button: string;
    buttonTitle: string;
    title: string;
    subtitle: string;
    language: string;
    languageDesc: string;
    musicPlayer: string;
    musicPlayerDesc: string;
    characterMoods: string;
    characterMoodsDesc: string;
    characterMoodSounds: string;
    characterMoodSoundsDesc: string;
  };
  radio: {
    playMusic: string;
    pauseMusic: string;
    nextTune: string;
    mood: string;
    songCode: string;
    copy: string;
    copied: string;
    pastePlaceholder: string;
    play: string;
    invalidCode: string;
    bringBackPreferences: string;
    bringBackSettings: string;
    hidePlayer: string;
    swipeUpHint: string;
  };
  settings: {
    title: string;
    back: string;
    categories: Record<string, { title: string; pageTitle?: string }>;
    general: {
      watchAll: string;
      watchAllDesc: string;
      ghosts: string;
      ghostsDesc: string;
      showStartDir: string;
      showStartDirDesc: string;
      showWorkspaceFolders: string;
      showWorkspaceFoldersDesc: string;
      showAreas: string;
      showAreasDesc: string;
      characterMoods: string;
      characterMoodsDesc: string;
      language: string;
      languageDesc: string;
    };
    sound: {
      musicPlayer: string;
      musicPlayerDesc: string;
      moodSounds: string;
      moodSoundsDesc: string;
      notifications: string;
      notificationsDesc: string;
      chimeVolume: string;
      chimeVolumeDesc: string;
      turnDone: string;
      turnDoneDesc: string;
      waitingForInput: string;
      waitingForInputDesc: string;
      permissionRequest: string;
      permissionRequestDesc: string;
    };
    labels: {
      showWhenTitle: string;
      statuses: Record<'active' | 'permissionRequest' | 'waitingForInput' | 'done', string>;
      previewStatuses: Record<'active' | 'permissionRequest' | 'waitingForInput' | 'done', string>;
      parts: Record<
        'dot' | 'name' | 'teamRole' | 'activity' | 'directory' | 'branch' | 'gauge',
        string
      >;
      sizes: Record<'small' | 'normal' | 'large', string>;
      showPermissionBubble: string;
      showPermissionBubbleDesc: string;
      restingParts: string;
      restingPartsDesc: string;
      restingPartsNone: string;
      hoveredParts: string;
      hoveredPartsDesc: string;
      labelSize: string;
      labelSizeDesc: string;
      restingOpacity: string;
      restingOpacityDesc: string;
      resetLabels: string;
      resetLabelsDesc: string;
      resetAction: string;
      previewStatusAria: string;
      atRest: string;
      hovered: string;
      noLabelNote: (statusLabel: string) => string;
      nothingToShowNote: string;
    };
  };
}

const EN_STRINGS: UiStrings = {
  viewOnly: 'View only',
  close: 'Close',
  closeAgent: 'Close agent',
  closeShell: 'Close shell',
  toolbar: {
    newAgent: 'New agent',
    launchAgent: 'Launch agent',
    terminalUnavailable: 'Terminal unavailable on this server.',
    roster: 'Roster',
    hideRoster: 'Hide roster',
    rosterHint: 'Launch an agent as one of your characters, or edit them',
    layout: 'Layout',
    editLayout: 'Edit office layout',
    settings: 'Settings',
  },
  mobileMenu: {
    menu: 'Menu',
    conversations: 'Conversations',
    closeMenu: 'Close menu',
    settings: 'Settings',
  },
  agentNumber: (id) => `Agent ${id}`,
  worktreeBranch: (branch) => `worktree ${branch}`,
  contextLeftShort: (pct) => `${pct}% context left`,
  contextLeftDetail: (pct, usedK, maxK) =>
    `${pct}% context left (${usedK}k of ${maxK}k tokens used)`,
  modelLabel: (model) => `Model: ${model}`,
  connection: {
    connecting: 'Connecting…',
    reconnecting: 'Reconnecting…',
    disconnected: 'Disconnected',
  },
  zoom: {
    zoomIn: 'Zoom in (Ctrl+Scroll)',
    zoomOut: 'Zoom out (Ctrl+Scroll)',
  },
  version: {
    seeWhatsNew: "See what's new!",
    updatedTo: (ver) => `Updated to v${ver}!`,
  },
  preferences: {
    button: 'Preferences',
    buttonTitle: 'Local browser preferences',
    title: 'Local preferences',
    subtitle: 'Saved in this browser only.',
    language: 'Language',
    languageDesc: 'Display language for statuses and UI.',
    musicPlayer: 'Music Player',
    musicPlayerDesc: 'Show the office radio at the bottom right.',
    characterMoods: 'Character Moods',
    characterMoodsDesc: 'Frustration, fatigue, keyboard smashes, steam, naps and pokes.',
    characterMoodSounds: 'Character Mood Sounds',
    characterMoodSoundsDesc: '8-bit sound effects for character moods and pets.',
  },
  radio: {
    playMusic: 'Play music',
    pauseMusic: 'Pause music',
    nextTune: 'Next tune',
    mood: 'Mood',
    songCode: 'Song code',
    copy: 'Copy',
    copied: 'Copied',
    pastePlaceholder: 'Paste a song code',
    play: 'Play',
    invalidCode: 'Not a song code. They look like TOWN-5-8F3A21C0.',
    bringBackPreferences: 'Bring it back from Preferences.',
    bringBackSettings: 'Bring it back from Settings.',
    hidePlayer: 'Hide player',
    swipeUpHint: 'Swipe up for music',
  },
  settings: {
    title: 'Settings',
    back: 'Back',
    categories: {
      general: { title: 'General' },
      sound: { title: 'Sound' },
      agents: { title: 'Agents' },
      'agent-labels': { title: 'Labels', pageTitle: 'Agent Labels' },
      'pixel-office-mcp': { title: 'Pixel Office MCP' },
      'external-assets': { title: 'External assets' },
      help: { title: 'Help' },
      about: { title: 'About' },
    },
    general: {
      watchAll: 'Watch All Sessions',
      watchAllDesc:
        "Bring in sessions started anywhere on this machine, not only in the office's folders.",
      ghosts: 'Display Headless as Ghosts',
      ghostsDesc:
        'Draw agents the office has no terminal for (sessions it brought in from elsewhere) see-through.',
      showStartDir: 'Show Start Directory',
      showStartDirDesc:
        'List the folder Pixel Agents was started in among the Directories to launch into.',
      showWorkspaceFolders: 'Show Workspace Folders',
      showWorkspaceFoldersDesc:
        "List this window's workspace folders among the Directories to launch into.",
      showAreas: 'Show Areas',
      showAreasDesc: 'Tint each Area of the office in its colour, not only while editing Areas.',
      characterMoods: 'Character Moods',
      characterMoodsDesc:
        'Show playful reactions while agents work or rest — frustration, fatigue, keyboard smashes, steam, naps and pokes. Kept per browser.',
      language: 'Language',
      languageDesc: 'Display language for agent statuses and interface text. Kept per browser.',
    },
    sound: {
      musicPlayer: 'Music Player',
      musicPlayerDesc: "The office radio's player, at the foot of the office. Kept per browser.",
      moodSounds: 'Character Mood Sounds',
      moodSoundsDesc:
        'Play 8-bit sound effects for character moods, keyboard smashes, steam, naps, pokes and pets. Kept per browser.',
      notifications: 'Sound Notifications',
      notificationsDesc:
        'A chime when an agent finishes its turn or needs you. On, you choose its volume and the moments it plays at.',
      chimeVolume: 'Chime Volume',
      chimeVolumeDesc: 'How loud the chime is. It plays once at the new volume when you let go.',
      turnDone: 'Turn Done',
      turnDoneDesc: 'Chime when an agent finishes its turn.',
      waitingForInput: 'Waiting for Input',
      waitingForInputDesc: 'Chime when an agent stops to wait for your answer.',
      permissionRequest: 'Permission Request',
      permissionRequestDesc: 'Chime when an agent asks for permission to use a tool.',
    },
    labels: {
      showWhenTitle: 'Show agent labels when:',
      statuses: {
        active: 'Agent Is Working',
        permissionRequest: 'Waiting for Permission',
        waitingForInput: 'Waiting for Input',
        done: 'Turn Is Done',
      },
      previewStatuses: {
        active: 'Active',
        permissionRequest: 'Permission Request',
        waitingForInput: 'Waiting for Input',
        done: 'Done',
      },
      parts: {
        dot: 'Status Dot',
        name: 'Name',
        teamRole: 'Team Role',
        activity: 'Activity',
        directory: 'Directory',
        branch: 'Branch',
        gauge: 'Context Gauge',
      },
      sizes: {
        small: 'Small',
        normal: 'Normal',
        large: 'Large',
      },
      showPermissionBubble: 'Show Permission Bubble',
      showPermissionBubbleDesc: 'The “…” speech bubble over an agent that asks for permission.',
      restingParts: 'Resting Parts',
      restingPartsDesc: 'What a label shows at rest.',
      restingPartsNone: 'None chosen: an agent shows no label at rest.',
      hoveredParts: 'Hovered Parts',
      hoveredPartsDesc: 'What a label shows while its character is hovered or selected.',
      labelSize: 'Label Size',
      labelSizeDesc: "The size of every label's text, sub-agents' included.",
      restingOpacity: 'Resting Opacity',
      restingOpacityDesc: 'How faint a label is at rest.',
      resetLabels: 'Reset Agent Labels',
      resetLabelsDesc:
        'Back to the defaults: no label at rest, every part, normal size, 75%, the permission bubble on.',
      resetAction: 'Reset',
      previewStatusAria: 'Preview Status',
      atRest: 'At rest',
      hovered: 'Hovered',
      noLabelNote: (statusLabel) => `No label at rest while ${statusLabel}.`,
      nothingToShowNote: 'The resting label has nothing to show.',
    },
  },
};

const ZH_STRINGS: UiStrings = {
  viewOnly: '只读模式',
  close: '关闭',
  closeAgent: '关闭小人',
  closeShell: '关闭终端',
  toolbar: {
    newAgent: '新建小人',
    launchAgent: '启动小人',
    terminalUnavailable: '当前服务端未开启终端功能。',
    roster: '角色名册',
    hideRoster: '收起名册',
    rosterHint: '选择角色启动小人，或自定义角色形象',
    layout: '布局',
    editLayout: '编辑办公室布局',
    settings: '设置',
  },
  mobileMenu: {
    menu: '菜单',
    conversations: '会话列表',
    closeMenu: '关闭菜单',
    settings: '设置',
  },
  agentNumber: (id) => `小人 #${id}`,
  worktreeBranch: (branch) => `分支 ${branch}`,
  contextLeftShort: (pct) => `剩余上下文 ${pct}%`,
  contextLeftDetail: (pct, usedK, maxK) => `剩余上下文 ${pct}%（已用 ${usedK}k / ${maxK}k tokens）`,
  modelLabel: (model) => `模型: ${model}`,
  connection: {
    connecting: '连接中…',
    reconnecting: '重连中…',
    disconnected: '连接已断开',
  },
  zoom: {
    zoomIn: '放大 (Ctrl+滚轮)',
    zoomOut: '缩小 (Ctrl+滚轮)',
  },
  version: {
    seeWhatsNew: '查看更新日志',
    updatedTo: (ver) => `已更新至 v${ver}！`,
  },
  preferences: {
    button: '偏好设置',
    buttonTitle: '本地浏览器偏好设置',
    title: '本地偏好设置',
    subtitle: '仅保存在当前浏览器。',
    language: '界面语言',
    languageDesc: '切换小人状态与界面显示语言。',
    musicPlayer: '音乐播放器',
    musicPlayerDesc: '在右下角显示办公室电台。',
    characterMoods: '角色趣味情绪',
    characterMoodsDesc: '愤怒、疲惫、砸键盘、过热冒烟、打瞌睡与戳小人互动。',
    characterMoodSounds: '趣味音效',
    characterMoodSoundsDesc: '角色情绪、砸键盘、打瞌睡与撸宠物的 8-bit 音效。',
  },
  radio: {
    playMusic: '播放音乐',
    pauseMusic: '暂停音乐',
    nextTune: '下一首',
    mood: '氛围',
    songCode: '曲目代码',
    copy: '复制',
    copied: '已复制',
    pastePlaceholder: '粘贴曲目代码',
    play: '播放',
    invalidCode: '无效的曲目代码，格式如 TOWN-5-8F3A21C0。',
    bringBackPreferences: '可在「偏好设置」中重新打开。',
    bringBackSettings: '可在「设置」中重新打开。',
    hidePlayer: '隐藏播放器',
    swipeUpHint: '上滑打开音乐',
  },
  settings: {
    title: '设置',
    back: '返回',
    categories: {
      general: { title: '通用' },
      sound: { title: '声音' },
      agents: { title: '代理' },
      'agent-labels': { title: '状态标签', pageTitle: '小人状态标签' },
      'pixel-office-mcp': { title: 'Pixel Office MCP' },
      'external-assets': { title: '外部素材' },
      help: { title: '帮助' },
      about: { title: '关于' },
    },
    general: {
      watchAll: '监控所有会话',
      watchAllDesc: '显示本机任意目录启动的会话，而不仅限于办公室配置的目录。',
      ghosts: '无终端代理半透明显示',
      ghostsDesc: '将外部接入且无内置终端的小人以半透明幽灵样式显示。',
      showStartDir: '显示启动目录',
      showStartDirDesc: '在启动抽屉中列出 Pixel Agents 启动时所在的目录。',
      showWorkspaceFolders: '显示工作区目录',
      showWorkspaceFoldersDesc: '在启动抽屉中列出当前窗口的工作区目录。',
      showAreas: '显示区域着色',
      showAreasDesc: '平时也显示各个办公室区域的颜色分区，而不仅在编辑区域时显示。',
      characterMoods: '角色趣味情绪',
      characterMoodsDesc:
        '小人工作或休息时触发愤怒、疲惫、砸键盘、过热冒烟、打瞌睡与戳小人互动。按浏览器保存。',
      language: '界面语言',
      languageDesc: '小人状态与界面文字的显示语言。按浏览器保存。',
    },
    sound: {
      musicPlayer: '音乐播放器',
      musicPlayerDesc: '在办公室底部显示 8-bit 背景电台。按浏览器保存。',
      moodSounds: '趣味音效',
      moodSoundsDesc:
        '播放角色情绪、砸键盘、蒸汽、打瞌睡、戳小人与撸宠物的 8-bit 音效。按浏览器保存。',
      notifications: '提示音效',
      notificationsDesc: '小人完成本轮任务或需要你操作时播放提示音。开启后可调节音量与触发时机。',
      chimeVolume: '提示音量',
      chimeVolumeDesc: '调节提示音大小，松手时会按新音量试播一次。',
      turnDone: '任务完成',
      turnDoneDesc: '小人完成当前回合时播放提示音。',
      waitingForInput: '等待输入',
      waitingForInputDesc: '小人停下来等待你回复时播放提示音。',
      permissionRequest: '审批请求',
      permissionRequestDesc: '小人请求批准使用工具时播放提示音。',
    },
    labels: {
      showWhenTitle: '在以下状态常驻显示小人标签：',
      statuses: {
        active: '小人工作中',
        permissionRequest: '等待审批',
        waitingForInput: '等待输入',
        done: '回合已完成',
      },
      previewStatuses: {
        active: '工作中',
        permissionRequest: '等待审批',
        waitingForInput: '等待输入',
        done: '已完成',
      },
      parts: {
        dot: '状态点',
        name: '名称',
        teamRole: '团队角色',
        activity: '当前活动',
        directory: '项目目录',
        branch: '分支',
        gauge: '上下文条',
      },
      sizes: {
        small: '小',
        normal: '中',
        large: '大',
      },
      showPermissionBubble: '显示审批气泡',
      showPermissionBubbleDesc: '小人请求审批时在头顶显示“…”气泡。',
      restingParts: '常驻显示字段',
      restingPartsDesc: '未悬停时常驻标签显示的内容。',
      restingPartsNone: '未勾选任何字段：小人静置时不显示标签。',
      hoveredParts: '悬停显示字段',
      hoveredPartsDesc: '鼠标悬停或选中小人时标签显示的内容。',
      labelSize: '标签字号',
      labelSizeDesc: '所有小人（含子代理）标签的文字大小。',
      restingOpacity: '常驻透明度',
      restingOpacityDesc: '未悬停时常驻标签的清晰程度。',
      resetLabels: '重置状态标签',
      resetLabelsDesc: '恢复默认：静置不显示、展示全部字段、中号字体、75% 透明度、开启审批气泡。',
      resetAction: '重置',
      previewStatusAria: '预览状态',
      atRest: '静置',
      hovered: '悬停',
      noLabelNote: (statusLabel) => `「${statusLabel}」状态下静置不显示标签。`,
      nothingToShowNote: '常驻标签未勾选任何显示字段。',
    },
  },
};

export function uiText(loc: Locale = locale): UiStrings {
  return loc === 'zh-CN' ? ZH_STRINGS : EN_STRINGS;
}

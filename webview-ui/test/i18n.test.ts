import { afterEach, describe, expect, it } from 'vitest';

import {
  currentLocale,
  LOCALE_OPTIONS,
  localizeActivity,
  localizeFurnitureText,
  localizeMoodTag,
  localizeRadioMood,
  localizeTeamRole,
  resetLocaleForTests,
  setLocale,
  subscribeLocale,
  uiText,
} from '../src/i18n.js';

describe('i18n', () => {
  afterEach(() => {
    resetLocaleForTests('en');
  });

  it('defaults to English in Node and switches locales with subscriber notification', () => {
    expect(currentLocale()).toBe('en');
    expect(LOCALE_OPTIONS.map((o) => o.value)).toEqual(['en', 'zh-CN']);

    let notified = 0;
    const unsub = subscribeLocale(() => {
      notified += 1;
    });
    try {
      setLocale('zh-CN');
      expect(currentLocale()).toBe('zh-CN');
      expect(notified).toBe(1);

      // Setting the same locale again is a no-op.
      setLocale('zh-CN');
      expect(notified).toBe(1);

      setLocale('en');
      expect(currentLocale()).toBe('en');
      expect(notified).toBe(2);
    } finally {
      unsub();
    }
  });

  it('passes through strings untouched in English', () => {
    expect(localizeActivity('Working', 'en')).toBe('Working');
    expect(localizeActivity('Codex: Bash', 'en')).toBe('Codex: Bash');
    expect(localizeActivity('Editing App.tsx', 'en')).toBe('Editing App.tsx');
    expect(localizeMoodTag('Smashing keyboard!', 'en')).toBe('Smashing keyboard!');
    expect(localizeTeamRole('LEAD', 'en')).toBe('LEAD');
    expect(localizeRadioMood('town', 'Town', 'en')).toBe('Town');
    expect(localizeFurnitureText('Busy', 'en')).toBe('Busy');
  });

  it('translates common agent statuses and Codex/OpenCode/Claude tool activities to Chinese', () => {
    expect(localizeActivity('Working', 'zh-CN')).toBe('工作中');
    expect(localizeActivity('Idle', 'zh-CN')).toBe('空闲中');
    expect(localizeActivity('Needs approval', 'zh-CN')).toBe('等待审批');
    expect(localizeActivity('Waiting for input', 'zh-CN')).toBe('等待输入');
    expect(localizeActivity('Waiting for your answer', 'zh-CN')).toBe('等待你的回复');

    // Observed Codex & OpenCode tools
    expect(localizeActivity('Codex: Bash', 'zh-CN')).toBe('Codex · 执行命令');
    expect(localizeActivity('Codex: apply_patch', 'zh-CN')).toBe('Codex · 修改代码');
    expect(localizeActivity('Codex: read_file', 'zh-CN')).toBe('Codex · 读取文件');
    expect(localizeActivity('OpenCode: Edit', 'zh-CN')).toBe('OpenCode · 修改代码');
    expect(localizeActivity('OpenCode: Grep', 'zh-CN')).toBe('OpenCode · 搜索代码');
    expect(localizeActivity('Codex: CustomTool', 'zh-CN')).toBe('Codex · CustomTool');

    // Claude Code formatted tool lines
    expect(localizeActivity('Reading index.ts', 'zh-CN')).toBe('读取 index.ts');
    expect(localizeActivity('Editing App.tsx', 'zh-CN')).toBe('编辑 App.tsx');
    expect(localizeActivity('Writing foo.md', 'zh-CN')).toBe('写入 foo.md');
    expect(localizeActivity('Running: npm test', 'zh-CN')).toBe('执行: npm test');
    expect(localizeActivity('Subtask: audit routes', 'zh-CN')).toBe('子任务: audit routes');
    expect(localizeActivity('Creating team: alpha', 'zh-CN')).toBe('创建团队: alpha');
    expect(localizeActivity('Using WebFetch', 'zh-CN')).toBe('使用 WebFetch');
  });

  it('translates mood tags, team roles, radio moods, and furniture labels', () => {
    expect(localizeMoodTag('Smashing keyboard!', 'zh-CN')).toBe('正在砸键盘！');
    expect(localizeMoodTag('Exhausted', 'zh-CN')).toBe('累瘫了');
    expect(localizeMoodTag('Dozing off...', 'zh-CN')).toBe('打瞌睡中...');
    expect(localizeMoodTag('Overheating!', 'zh-CN')).toBe('脑袋过热冒烟！');
    expect(localizeMoodTag('Unknown', 'zh-CN')).toBe('Unknown');

    expect(localizeTeamRole('LEAD', 'zh-CN')).toBe('队长');
    expect(localizeTeamRole('REVIEWER', 'zh-CN')).toBe('REVIEWER');

    expect(localizeRadioMood('auto', 'Auto', 'zh-CN')).toBe('自动');
    expect(localizeRadioMood('town', 'Town', 'zh-CN')).toBe('小镇');
    expect(localizeRadioMood('arcade', 'Arcade', 'zh-CN')).toBe('街机');

    expect(localizeFurnitureText('Busy', 'zh-CN')).toBe('使用中');
    expect(localizeFurnitureText('Shell · my-app', 'zh-CN')).toBe('终端 · my-app');
    expect(localizeFurnitureText("Byte's PC", 'zh-CN')).toBe('Byte 的电脑');
  });

  it('provides complete English and Chinese UI string tables', () => {
    const en = uiText('en');
    const zh = uiText('zh-CN');

    expect(en.viewOnly).toBe('View only');
    expect(zh.viewOnly).toBe('只读模式');
    expect(en.preferences.button).toBe('Preferences');
    expect(zh.preferences.button).toBe('偏好设置');
    expect(en.settings.general.language).toBe('Language');
    expect(zh.settings.general.language).toBe('界面语言');
    expect(en.contextLeftShort(64)).toBe('64% context left');
    expect(zh.contextLeftShort(64)).toBe('剩余上下文 64%');
    expect(en.modelLabel('gpt-6.3-astra')).toBe('Model: gpt-6.3-astra');
    expect(zh.modelLabel('gpt-6.3-astra')).toBe('模型: gpt-6.3-astra');
    expect(zh.settings.labels.noLabelNote('工作中')).toBe('「工作中」状态下静置不显示标签。');
  });
});

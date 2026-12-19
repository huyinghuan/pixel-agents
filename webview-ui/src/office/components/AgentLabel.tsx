/**
 * The agent label: the ONE drawing of the box over a character, from plain
 * facts and the view the rule chose (agentLabelView.ts). It knows no office
 * state, so the office's overlay (ToolOverlay, which places it over each
 * character) and the Settings preview draw the same label.
 */

import { Button } from '../../components/ui/Button.js';
import { PixelIcon } from '../../components/ui/PixelIcon.js';
import {
  AGENT_LABEL_FONT_PX,
  CONTEXT_GAUGE_GAP_PX,
  CONTEXT_GAUGE_HEIGHT_PX,
  CONTEXT_GAUGE_WIDTH_PX,
  MOOD_LABEL_COLORS,
  TEAM_LEAD_COLOR,
  TEAM_ROLE_COLOR,
} from '../../constants.js';
import {
  localizeActivity,
  localizeMoodTag,
  localizeTeamRole,
  uiText,
  useLocale,
} from '../../i18n.js';
import {
  type AgentLabelFacts,
  agentLabelHasBox,
  agentLabelName,
  type AgentLabelView,
} from '../agentLabelView.js';
import { ContextBar } from '../ContextBar.js';
import { contextLeft } from '../contextGauge.js';

const DOT_COLOR = {
  active: 'var(--color-status-active)',
  attention: 'var(--color-status-permission)',
} as const;

export function AgentLabel({
  view,
  facts,
  onClose,
}: {
  view: AgentLabelView;
  facts: AgentLabelFacts;
  /** The close button's press (shown only where the view gives one). */
  onClose?: () => void;
}) {
  // A label that gives way draws nothing.
  const locale = useLocale();
  const text = uiText(locale);
  const lineLeading = locale === 'zh-CN' ? 'leading-tight' : 'leading-none';
  if (view.parts.length === 0 && !view.close) return null;
  const has = (part: AgentLabelView['parts'][number]) => view.parts.includes(part);
  const font = AGENT_LABEL_FONT_PX[view.size];
  const origin = [has('directory') && facts.directory, has('name') && agentLabelName(facts)].filter(
    Boolean,
  );
  const branch = has('branch') ? facts.branch : null;
  const gauge = has('gauge') ? facts.gauge : null;
  const used = gauge ? gauge.tokens / gauge.maxTokens : 0;
  return (
    <div
      // Grows upward from where it is placed, so extra lines and the context
      // gauge never reach down over the head.
      className="flex flex-col items-center"
      style={{ opacity: view.opacity }}
    >
      {agentLabelHasBox(view) && (
        <div
          data-testid="agent-label-box"
          className="flex items-center border-border px-8 pt-2 pb-4 gap-5 pixel-panel whitespace-nowrap max-w-2xs"
        >
          {has('dot') && facts.dot && (
            <span
              className={`w-6 h-6 rounded-full shrink-0 ${facts.dot === 'active' ? 'pixel-pulse' : ''}`}
              style={{ background: DOT_COLOR[facts.dot] }}
            />
          )}
          <div className="flex flex-col gap-0 overflow-hidden">
            {has('teamRole') && facts.teamRole && (
              <span
                className={`overflow-hidden text-ellipsis block ${lineLeading}`}
                style={{
                  fontSize: font.teamRole,
                  color: facts.teamRole.lead ? TEAM_LEAD_COLOR : TEAM_ROLE_COLOR,
                  fontWeight: facts.teamRole.lead ? 'bold' : undefined,
                }}
              >
                {localizeTeamRole(facts.teamRole.text, locale)}
              </span>
            )}
            {has('activity') && (
              <span
                className={`overflow-hidden text-ellipsis block ${lineLeading}`}
                style={{
                  fontSize: facts.isSubagent ? font.subagentActivity : font.activity,
                  fontStyle: facts.isSubagent ? 'italic' : undefined,
                }}
              >
                {localizeActivity(facts.activity, locale)}
              </span>
            )}
            {(origin.length > 0 || branch) && (
              // `<directory> · <name> · <icon> <branch>`, each part when it has one.
              <span
                data-testid="agent-overlay-origin"
                className={`${lineLeading} overflow-hidden text-ellipsis block`}
                style={{ fontSize: font.origin }}
              >
                {origin.join(' · ')}
                {branch && (
                  <>
                    {origin.length > 0 && ' · '}
                    <span data-testid="agent-overlay-worktree" className="inline-flex">
                      <PixelIcon name="worktree" scale={1} />
                    </span>{' '}
                    {branch}
                  </>
                )}
              </span>
            )}
            {view.form === 'hovered' && facts.model && (
              <span
                data-testid="agent-overlay-model"
                className={`${lineLeading} overflow-hidden text-ellipsis block text-text-muted`}
                style={{ fontSize: font.origin }}
              >
                {text.modelLabel(facts.model)}
              </span>
            )}
            {view.form === 'hovered' && facts.moodTag && (
              <span
                data-testid="agent-overlay-mood"
                className={`${lineLeading} overflow-hidden text-ellipsis block`}
                style={{
                  fontSize: font.origin,
                  color: MOOD_LABEL_COLORS[facts.moodTag.tone],
                }}
              >
                {localizeMoodTag(facts.moodTag.text, locale)}
              </span>
            )}
          </div>
          {view.close && onClose && (
            <Button
              variant="ghost"
              size="icon"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              title={text.closeAgent}
              className="ml-2 shrink-0"
            >
              {/* The panel's padding favours the text (pb > pt) and the × fills
                rows 1–5 of its grid: 3px lower centres it on the label line. */}
              <PixelIcon name="close" className="translate-y-3" />
            </Button>
          )}
        </div>
      )}
      {gauge && (
        <ContextBar
          used={used}
          width={CONTEXT_GAUGE_WIDTH_PX}
          height={CONTEXT_GAUGE_HEIGHT_PX}
          style={{ marginTop: CONTEXT_GAUGE_GAP_PX }}
          title={text.contextLeftDetail(
            Math.round(contextLeft(used) * 100),
            (gauge.tokens / 1000).toFixed(0),
            (gauge.maxTokens / 1000).toFixed(0),
          )}
          testId="context-gauge"
          pct={Math.round(used * 100)}
        />
      )}
    </div>
  );
}

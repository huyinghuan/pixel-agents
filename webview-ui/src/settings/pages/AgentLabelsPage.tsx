import { useId } from 'react';

import type {
  AgentLabelOpacity,
  AgentLabelPart,
  AgentLabelSize,
  AgentLabelStatus,
} from '../../../../core/src/agentLabelSetting.js';
import {
  AGENT_LABEL_OPACITIES,
  AGENT_LABEL_PARTS,
  AGENT_LABEL_SIZES,
  AGENT_LABEL_STATUSES,
  DEFAULT_AGENT_LABEL,
} from '../../../../core/src/agentLabelSetting.js';
import { Checkbox } from '../../components/ui/Checkbox.js';
import { uiText, useLocale } from '../../i18n.js';
import { ActionRow, ChoiceRow, SettingRow, SubRows, SwitchRow } from '../rows.js';
import { changeAgentLabel, useSettings } from '../useSettings.js';
import { AgentLabelPreview } from './AgentLabelPreview.js';

const OPACITY_OPTIONS = AGENT_LABEL_OPACITIES.map((opacity) => ({
  value: opacity,
  label: `${opacity}%`,
}));

/** `values` with `value` switched on or off, in `order`. */
function toggled<T>(order: readonly T[], values: readonly T[], value: T, on: boolean): T[] {
  return order.filter((v) => (v === value ? on : values.includes(v)));
}

/**
 * Agents → Labels, the Agent Labels page: in which statuses an agent's short
 * resting label stays over its character (the switches under "Show agent
 * labels when:"; all off: no label until the character is hovered or
 * selected), whether the permission request's speech bubble shows, the parts of each form, the size and how faint a resting
 * label is. A hovered or selected label is always opaque.
 */
export function AgentLabelsPage() {
  const setting = useSettings().agentLabel;
  const locale = useLocale();
  const t = uiText(locale).settings.labels;
  const { statuses } = setting.resting;
  const sizeOptions = AGENT_LABEL_SIZES.map((size) => ({
    value: size,
    label: t.sizes[size],
  }));
  const setShown = (status: AgentLabelStatus, on: boolean) =>
    changeAgentLabel({
      ...setting,
      resting: {
        ...setting.resting,
        statuses: toggled(AGENT_LABEL_STATUSES, statuses, status, on),
      },
    });
  return (
    <>
      <AgentLabelPreview setting={setting} />
      <SubRows title={t.showWhenTitle}>
        {AGENT_LABEL_STATUSES.map((status) => (
          <SwitchRow
            key={status}
            name={t.statuses[status]}
            checked={statuses.includes(status)}
            onChange={(on) => setShown(status, on)}
          />
        ))}
      </SubRows>
      <SwitchRow
        name={t.showPermissionBubble}
        description={t.showPermissionBubbleDesc}
        checked={setting.permissionBubble}
        onChange={(permissionBubble) => changeAgentLabel({ ...setting, permissionBubble })}
      />
      <PartsRow
        name={t.restingParts}
        description={setting.resting.parts.length === 0 ? t.restingPartsNone : t.restingPartsDesc}
        partLabels={t.parts}
        parts={setting.resting.parts}
        onChange={(parts) =>
          changeAgentLabel({ ...setting, resting: { ...setting.resting, parts } })
        }
      />
      <PartsRow
        name={t.hoveredParts}
        description={t.hoveredPartsDesc}
        partLabels={t.parts}
        parts={setting.hovered.parts}
        onChange={(parts) => changeAgentLabel({ ...setting, hovered: { parts } })}
      />
      <ChoiceRow<AgentLabelSize>
        name={t.labelSize}
        description={t.labelSizeDesc}
        value={setting.size}
        options={sizeOptions}
        onChange={(size) => changeAgentLabel({ ...setting, size })}
      />
      <ChoiceRow<AgentLabelOpacity>
        name={t.restingOpacity}
        description={t.restingOpacityDesc}
        value={setting.restingOpacity}
        options={OPACITY_OPTIONS}
        onChange={(restingOpacity) => changeAgentLabel({ ...setting, restingOpacity })}
      />
      <ActionRow
        name={t.resetLabels}
        description={t.resetLabelsDesc}
        action={t.resetAction}
        onAction={() => changeAgentLabel(DEFAULT_AGENT_LABEL)}
      />
    </>
  );
}

/** One form's parts: a checkbox per part, in the list's order. */
function PartsRow({
  name,
  description,
  partLabels,
  parts,
  onChange,
}: {
  name: string;
  description: string;
  partLabels: Record<AgentLabelPart, string>;
  parts: readonly AgentLabelPart[];
  onChange: (parts: AgentLabelPart[]) => void;
}) {
  const id = useId();
  return (
    <SettingRow
      name={name}
      description={description}
      descriptionId={`${id}-description`}
      below={
        <div
          role="group"
          aria-label={name}
          aria-describedby={`${id}-description`}
          className="flex flex-wrap gap-x-12 gap-y-4 text-sm"
        >
          {AGENT_LABEL_PARTS.map((part) => (
            <Checkbox
              key={part}
              variant="inline"
              label={partLabels[part]}
              checked={parts.includes(part)}
              onChange={() =>
                onChange(toggled(AGENT_LABEL_PARTS, parts, part, !parts.includes(part)))
              }
            />
          ))}
        </div>
      }
    />
  );
}

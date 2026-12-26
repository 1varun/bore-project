import React from 'react';
import { Icon } from './ui';

export const RIGAI_SUGGESTIONS = [
  'SPM trend for last 30 min',
  'Average ROP today',
  'How to perform ACS Calibration?',
];

export default function RigAiWelcome({ busy, onAsk }) {
  return (
    <div className="assistant-welcome copilot-welcome">
      <span className="assistant-welcome-icon"><Icon name="auto_awesome" /></span>
      <h3>RigAI</h3>
      <div className="copilot-welcome-copy">
        <p><strong>Ask for a trend, a statistic or manual excerpts.</strong></p>
        <p>I can query <strong>Live/Historical Telemetry</strong> and <strong>Search Equipment Manuals</strong>.<br />Fast results use rig telemetry.<br />Questions cite indexed manuals.</p>
        <p>Tip: Use specific keywords for better results. Verify safety-critical details.</p>
      </div>
      <div className="assistant-suggestions">
        {RIGAI_SUGGESTIONS.map((suggestion) => (
          <button key={suggestion} type="button" onClick={() => onAsk(suggestion)} disabled={busy}>{suggestion}</button>
        ))}
      </div>
    </div>
  );
}

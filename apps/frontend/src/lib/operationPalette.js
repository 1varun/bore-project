// Shared operation colours for the dark dashboards and operation timelines.
// Drilling stands out in warm amber; Reaming / Backreaming pair dark green
// with bright mint; Tripping In / Out use deep royal blue and purple;
// Idle and Unknown use well-separated neutral tones.
export const OPERATION_COLORS = Object.freeze({
  DRILLING: '#FFB300',     // warm amber
  REAMING: '#2E7D32',      // dark green
  BACKREAMING: '#2EE6B8',  // bright mint
  CIRCULATING: '#00AEEF',  // sky blue
  TRIPPING_IN: '#2F3FD0',  // deep royal blue
  TRIPPING_OUT: '#A64DFF', // purple
  CASING: '#FF6FB5',       // light pink
  IDLE: '#B8C2CC',         // light grey, neutral
  TRANSITION: '#D32F2F',   // strong red
  UNKNOWN: '#3D4A5C',      // dark slate, darker than Idle
});

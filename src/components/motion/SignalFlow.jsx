import React, { useEffect, useRef, useState } from 'react';
import './signal-flow.css';

/** Minh họa quy trình, không biểu diễn số liệu hay kết quả phân tích thực tế. */
export default function SignalFlow({ className = '' }) {
  const rootRef = useRef(null);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    let visible = false;
    const update = () => setRunning(visible && !document.hidden);
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); });
    observer.observe(rootRef.current);
    document.addEventListener('visibilitychange', update);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', update); };
  }, []);

  return (
    <figure ref={rootRef} className={`signal-flow ${className}`} data-running={running}>
      <svg viewBox="0 0 600 300" aria-hidden="true" focusable="false">
        <g className="signal-flow__paths">
          <path d="M142 62H181Q202 62 202 84V128Q202 150 224 150H271" />
          <path d="M142 150H271" />
          <path d="M142 238H181Q202 238 202 216V172Q202 150 224 150H271" />
          <path d="M329 150H434" />
        </g>
        {[36, 124, 212].map((y, index) => (
          <g key={y} style={{ '--flow-delay': `${index * -2}s` }} className="signal-flow__message">
            <rect className="signal-flow__surface" x="18" y={y} width="124" height="52" rx="8" />
            <path className="signal-flow__icon" d={`M32 ${y + 15}h18v13H39l-7 5z`} />
            <path className="signal-flow__line" d={`M63 ${y + 20}h59M63 ${y + 31}h38`} />
          </g>
        ))}
        {[0, 1, 2].map(index => (
          <rect key={index} className="signal-flow__packet" width="8" height="4" rx="2" style={{ '--flow-delay': `${index * -2.6}s`, '--flow-y': `${60 + index * 88}px` }} />
        ))}
        <rect className="signal-flow__core" x="266" y="116" width="68" height="68" rx="14" />
        <g className="signal-flow__mark">
          <path d="M284 147v20h12M316 153v-20h-12" />
          <rect x="296" y="146" width="8" height="8" rx="2" />
        </g>
        <rect className="signal-flow__outbound" width="10" height="4" rx="2" />
        <g>
          <rect className="signal-flow__surface" x="434" y="94" width="148" height="112" rx="10" />
          <path className="signal-flow__icon" d="m450 117 4 4 8-9" />
          <path className="signal-flow__line" d="M475 117h87M450 144h112M450 157h91M450 170h104" />
          <path className="signal-flow__result" d="M450 190h66" />
        </g>
      </svg>
      <figcaption>
        <span>Phản hồi</span><span>Phân tích</span><span>Hành động</span>
      </figcaption>
      <p className="signal-flow__note">Minh họa quy trình Customer Radar</p>
    </figure>
  );
}

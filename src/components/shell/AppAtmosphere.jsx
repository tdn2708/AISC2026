import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';

const AppAtmosphere = () => {
  const { pathname } = useLocation();
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const update = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const mode = pathname === '/' ? 'story'
    : ['/auth', '/login', '/signup'].includes(pathname) ? 'welcome'
    : ['/reports', '/settings', '/trust', '/dieu-khoan', '/chinh-sach-du-lieu'].includes(pathname) ? 'quiet' : 'work';
  return (
      <div className="atmos" data-atmos={mode} data-paused={hidden} aria-hidden="true">
        <i /><i /><i /><span className="atmos-grid" />
        <svg className="atmos-contours" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" focusable="false">
          <g>
            <path d="M-240 740C180 820 220 80 760 180S1210 840 1660 180" />
            <path d="M-240 790C180 870 220 130 760 230S1210 890 1660 230" />
            <path d="M-240 840C180 920 220 180 760 280S1210 940 1660 280" />
          </g>
        </svg>
        <span className="atmos-streams"><b /><b /><b /></span>
        <span className="atmos-particles">
          {Array.from({ length: 9 }, (_, index) => (
            <b key={index} style={{ '--particle-x': `${8 + (index * 37) % 86}%`, '--particle-y': `${12 + (index * 23) % 76}%`, '--delay': `${-index * 1.7}s` }} />
          ))}
        </span>
      </div>
  );
};

export default AppAtmosphere;

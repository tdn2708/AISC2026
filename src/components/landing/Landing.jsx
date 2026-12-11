import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { LogoMark } from '../Logo';
import { Button, EvidenceSwatch, EVIDENCE_KINDS } from '../ui';
import { useReducedMotion } from '../motion';
import SignalFlow from '../motion/SignalFlow';
import { useTheme } from '../../hooks/useTheme';
import { SNAPSHOT_DATE, SAMPLE_NOTE, SCAN_SAMPLES, SCAN_LABELS } from './data';
// Engine scroll-craft chép nguyên văn (không sửa). CSS của engine có luật toàn cục
// (body, :focus-visible, img), nên KHÔNG import thường: nạp dạng chuỗi và chỉ gắn
// vào <head> trong lúc trang giới thiệu đang mở, rời trang là gỡ.
import engineCss from '../../vendor/scrollcraft/scrollcraft.css?inline';
import '../../vendor/scrollcraft/scrollcraft.js';
import { PLANS } from '../../lib/plans';
import './landing.css';

/**
 * TRANG GIỚI THIỆU CÔNG KHAI (`/`, F3-01 đến F3-07)
 * ------------------------------------------------------------------
 * Brief, ngữ pháp, đường cảm xúc, bảng điểm: scrollcraft/builds/gioi-thieu/BRIEF.md.
 * Quy trình sản phẩm được minh họa bằng SignalFlow, không dùng tổng số hoặc
 * tỷ lệ từ kho mô phỏng làm bằng chứng. Trang không gọi /trust/health.
 * Ảnh chụp giao diện và bình luận ví dụ luôn ghi rõ nguồn mô phỏng.
 *
 * ẢNH CHỤP APP BẢN MỚI (sau F4 đến F7, chụp 13/11/2026 03:11, giảm chuyển động bật):
 *   public/landing/tong-quan-{light,dark}.webp       Tổng quan nguyên màn (hero, lớp giữa)
 *   public/landing/bang-so-lieu-{light,dark}.webp    Bảng số liệu, bỏ thanh bên (hero lớp sau, rãnh)
 *   public/landing/so-doi-chieu-{light,dark}.webp    tờ sổ đối chiếu cắt ra, góc bo trong suốt (hero lớp trước)
 *   public/landing/viec-hom-nay-{light,dark}.webp    khối Việc hôm nay (rãnh)
 *   public/landing/livestream-{light,dark}.webp      báo cáo sau live của phiên mô phỏng (rãnh)
 *   public/landing/nhom.webp                         ảnh nhóm, cắt bớt tường trống (không chụp lại)
 * Chụp lại (backend local chỉ đọc ở :5000, Vite ở :5199, puppeteer-core ở `npm root -g`;
 * script chặn mọi request không phải GET):
 *   node <scratchpad>/cap_app.mjs  http://localhost:5199 cap/light light   (rồi dark)
 *   node <scratchpad>/cap_live.mjs http://localhost:5199 cap/light light "Báo cáo sau live"   (rồi dark)
 *   python <scratchpad>/make_webp.py cap .hallmark/team/nhom-customer-radar.png public/landing
 * (Ba script đó chép lại trong .hallmark/shots/F3/scripts/.) Ảnh 1440x900 ở tỉ lệ 1,5,
 * localStorage workspace=demo, cr-theme=light|dark, cr-session (đăng nhập bằng tài khoản mẫu qua POST /api/auth/login). Đổi kích thước
 * ảnh thì sửa width/height ở SHOTS bên dưới. Ảnh chụp có số của ngày chụp: chụp lại
 * thì sửa luôn SNAPSHOT_DATE trong data.js cho cùng ngày.
 */


// Gói và giá dùng chung với trang /bang-gia (src/lib/plans.js); thu tiền qua routes/billing.js

const SHOTS = {
  overview: { base: 'tong-quan', w: 1600, h: 1000 },
  insights: { base: 'bang-so-lieu', w: 1400, h: 972 },
  sheet: { base: 'so-doi-chieu', w: 552, h: 666 },
  today: { base: 'viec-hom-nay', w: 1400, h: 531 },
  live: { base: 'livestream', w: 1400, h: 972 }
};
const shot = (key, theme) => `/landing/${SHOTS[key].base}-${theme === 'dark' ? 'dark' : 'light'}.webp`;

const TEAM_ALT =
  'Nhóm Customer Radar. Hàng trên, từ trái sang: Nguyễn Thành Dũng, Phạm Văn Minh Phúc. ' +
  'Hàng dưới, từ trái sang: Nguyễn Ngọc Thanh Thảo, Nguyễn Triệu Vy, Lê Thị Thanh Thảo.';

const clamp01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t);

/** Gắn engine khi trang mở, gỡ sạch khi rời trang (destroy + bỏ CSS + bỏ lớp trên <html>). */
function useScrollCraft(rootRef, reduced) {
  useLayoutEffect(() => {
    const root = rootRef.current;
    const html = document.documentElement;
    const style = document.createElement('style');
    style.setAttribute('data-landing', 'scrollcraft');
    style.textContent = engineCss;
    document.head.appendChild(style);
    html.classList.add('lp-on');
    let api = null;
    try {
      api = window.ScrollCraft?.mount(root) || null;
    } catch {
      // Engine lỗi thì trang vẫn đọc được: CSS giữ mọi chữ hiện khi <html> chưa có .sc-ready
      api = null;
    }
    return () => {
      api?.destroy?.();
      style.remove();
      html.classList.remove('lp-on');
    };
    // Đổi chế độ giảm chuyển động thì cảnh ghim thành cảnh thường: gắn lại engine
  }, [rootRef, reduced]);
}

const sampleMeta = (x) => `${x.source}${x.rating ? `, ${x.rating} sao` : ''}, ${x.date}`;

// Khung ngắm quét từ p = SCAN_FROM tới SCAN_TO của nhịp "Cái giá" (--sc-p do engine đặt)
const SCAN_FROM = 0.3;
const SCAN_TO = 0.72;

/** Hai góc chữ L của logo A2 (đường nét gốc trong Logo.jsx), cắt từng góc, nét giữ 3 px khi phóng to */
const Corner = ({ at }) => (
  <svg
    className={`lp-scan__corner lp-scan__corner--${at}`}
    viewBox={at === 'bl' ? '1 5 7 10' : '8 1 7 10'}
    aria-hidden="true"
    focusable="false"
  >
    <path
      d={at === 'bl' ? 'M2.5 6.5V13.5H6.5' : 'M13.5 9.5V2.5H9.5'}
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="miter"
      vectorEffect="non-scaling-stroke"
    />
  </svg>
);

/**
 * KHUNG NGẮM (K5-05): hai góc chữ L của logo trôi xuống danh sách bình luận mẫu theo --sc-p.
 * Bình luận lọt trong khung được gắn nhãn đúng theo Trust Layer, rác và ảo mờ đi;
 * ngoài khung để nguyên. Chỉ transform (khung) và opacity (hàng, nhãn). Không JS hoặc giảm
 * chuyển động: không có khung, mọi hàng hiện nhãn đủ (bảng tĩnh có nhãn).
 */
function ScanList({ actRef, reduced }) {
  const listRef = useRef(null);
  const frameRef = useRef(null);

  useEffect(() => {
    const list = listRef.current;
    const frame = frameRef.current;
    const act = actRef.current;
    if (reduced || !list || !frame || !act) return undefined;
    list.classList.add('is-scan');
    const rows = Array.from(list.querySelectorAll('[data-scan-row]'));
    let raf = 0;
    const paint = () => {
      raf = 0;
      const bounds = act.getBoundingClientRect();
      const p = clamp01((window.innerHeight - bounds.top) / (window.innerHeight + bounds.height));
      const t = clamp01((p - SCAN_FROM) / (SCAN_TO - SCAN_FROM));
      const index = Math.min(rows.length - 1, Math.floor(t * rows.length));
      const row = rows[index];
      const y = row.offsetTop;
      frame.style.height = `${row.offsetHeight}px`;
      frame.style.transform = `translate3d(0, ${y}px, 0)`;
      rows.forEach((element, i) => { element.dataset.in = i === index ? '1' : '0'; });
    };
    const queue = () => {
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const remeasure = () => {
      queue();
    };
    const observer = new ResizeObserver(remeasure);
    observer.observe(list);
    remeasure();
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', remeasure);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', queue);
      window.removeEventListener('resize', remeasure);
      observer.disconnect();
      list.classList.remove('is-scan');
      frame.style.transform = '';
      frame.style.height = '';
    };
  }, [actRef, reduced]);

  return (
    <div className="lp-scan" ref={listRef}>
      <ul className="lp-scan__list">
        {SCAN_SAMPLES.slice(0, 3).map((x) => (
          <li key={x.id} className={`lp-scan__row lp-scan__row--${x.kind}`} data-scan-row="" data-in="0">
            <p className="lp-scan__text">{x.text}</p>
            <p className="lp-scan__meta">
              <span>{sampleMeta(x)}</span>
              <span className={`lp-scan__tag lp-scan__tag--${x.kind}`}>{SCAN_LABELS[x.kind]}</span>
            </p>
          </li>
        ))}
      </ul>
      <div className="lp-scan__frame" ref={frameRef} aria-hidden="true">
        <Corner at="tr" />
        <Corner at="bl" />
      </div>
      <p className="lp-scan__note">{SAMPLE_NOTE}. Nhãn là kết luận của Trust Layer.</p>
    </div>
  );
}


const Landing = ({ isAuthenticated = false }) => {
  const rootRef = useRef(null);
  const costRef = useRef(null);
  const reduced = useReducedMotion();
  const { theme } = useTheme();
  useScrollCraft(rootRef, reduced);
  const remeasure = () => window.dispatchEvent(new Event('resize'));

  useEffect(() => {
    const prev = document.title;
    document.title = 'Customer Radar: chỉ tin con số có chứng từ';
    return () => {
      document.title = prev;
      // Rời trang ở giữa chừng: trang kế tiếp mở từ đầu
      window.scrollTo(0, 0);
    };
  }, []);

  // Chưa đăng nhập: nút chính tới trang chọn (có "Vào bằng tài khoản mẫu"), liên kết trên thanh tới thẳng /login
  const cta = isAuthenticated ? { to: '/dashboard', label: 'Vào ứng dụng' } : { to: '/auth', label: 'Xem bản dùng thử' };
  const nav = isAuthenticated ? { to: '/dashboard', label: 'Vào ứng dụng' } : { to: '/login', label: 'Đăng nhập' };

  return (
    <div ref={rootRef} className={`lp ${reduced ? 'is-reduced' : ''}`}>
      {/* 1. NHẬN RA MÌNH: ba lớp ảnh app thật trượt lệch nhịp */}
      <section className="lp-hero" data-sc-act="flow" aria-labelledby="lp-h1">
        <header className="lp-wrap lp-nav">
          <Link to="/" className="lp-brand" aria-label="Customer Radar, trang giới thiệu">
            <LogoMark size={26} />
            <span>Customer Radar</span>
          </Link>
          <Link to={nav.to} className="lp-navlink">
            {nav.label}
          </Link>
        </header>
        <div className="lp-wrap lp-hero__grid">
          <div className="lp-hero__copy">
            <h1 id="lp-h1" className="lp-h1">Sáng nào cũng lướt bình luận khách?</h1>
            <p className="lp-lede">Customer Radar lọc rác và đánh giá ảo trước khi đếm.</p>
            <div className="lp-actions">
              <Button as={Link} to={cta.to} size="lg">
                {cta.label}
              </Button>
            </div>
          </div>
          <figure className="lp-hero__art">
            {/* Màn chính đứng đầu theo thứ tự đọc; lớp sau, lớp trước xếp bằng z-index */}
            <img
              className="lp-plane lp-plane--main"
              src={shot('overview', theme)}
              width={SHOTS.overview.w}
              height={SHOTS.overview.h}
              alt="Trang Tổng quan của Customer Radar: câu tóm tắt việc cần làm hôm nay, bên phải là sổ đối chiếu từ phản hồi thu thập tới số được tính."
              data-sc-parallax="0.5"
              fetchPriority="high"
              onLoad={remeasure}
            />
            <img
              className="lp-plane lp-plane--back"
              src={shot('insights', theme)}
              width={SHOTS.insights.w}
              height={SHOTS.insights.h}
              alt=""
              data-sc-parallax="1.6"
              onLoad={remeasure}
            />
            {/* Tấm kính: ảnh Bảng số liệu lùi xa nằm SAU nên mờ qua kính; Tổng quan và tờ sổ nằm TRƯỚC */}
            <div className="lp-glass glass-float" aria-hidden="true" data-sc-parallax="0.8" />
            <div className="lp-tilt" data-sc-tilt="3">
              <img
                className="lp-plane lp-plane--front"
                src={shot('sheet', theme)}
                width={SHOTS.sheet.w}
                height={SHOTS.sheet.h}
                alt=""
                data-sc-parallax="-1.3"
                onLoad={remeasure}
              />
            </div>
            <figcaption className="lp-hero__cap">Ảnh chụp ứng dụng, kho mô phỏng, {SNAPSHOT_DATE}.</figcaption>
          </figure>
        </div>
      </section>

      {/* Ví dụ từ kho mô phỏng có chú thích nguồn, không phải phản hồi khách hàng đang sử dụng sản phẩm. */}
      <section ref={costRef} className="lp-cost" data-sc-act="flow" aria-labelledby="lp-cost-h">
        <div className="lp-wrap lp-cost__inner">
          <div className="lp-cost__copy">
            <h2 id="lp-cost-h" className="lp-h2">Không phải phản hồi nào cũng có cùng giá trị.</h2>
            <p className="lp-cost__lede" data-sc-in="">
              Từ quảng cáo đến trải nghiệm mua hàng, mỗi phản hồi cần được xem xét trong đúng ngữ cảnh.
            </p>
            <p className="lp-cost__turn" data-sc-in="">
              Phát hiện nội dung cần kiểm tra, giữ lại phản hồi gốc để người duyệt đối chiếu.
            </p>
          </div>
          <ScanList actRef={costRef} reduced={reduced} />
        </div>
      </section>

      {/* Quy trình minh họa: không lấy số từ kho demo để làm bằng chứng sản phẩm. */}
      <section className="lp-process" data-sc-act="flow" aria-labelledby="lp-process-h">
        <div className="lp-wrap lp-process__grid">
          <div className="lp-process__copy">
            <p className="lp-process__eyebrow">Từ phản hồi đến hành động</p>
            <h2 id="lp-process-h" className="lp-h2">Bớt nhiễu.<br />Rõ điều cần làm.</h2>
            <p className="lp-process__lede">Một luồng làm việc để hiểu khách đang gặp chuyện gì và chọn cách xử lý có cơ sở.</p>
            <Link className="lp-process__link" to={cta.to}>Khám phá trong ứng dụng</Link>
          </div>
          <div className="lp-process__visual">
            <SignalFlow />
            <ol className="lp-process__steps">
              <li><span className="lp-process__number">01</span><div><h3>Tập hợp phản hồi</h3><p>Đưa đánh giá và bình luận về cùng một nơi để theo dõi.</p></div></li>
              <li><span className="lp-process__number">02</span><div><h3>Kiểm tra cơ sở</h3><p>Phân biệt chứng từ, nhãn người duyệt và nhận định của AI.</p></div></li>
              <li><span className="lp-process__number">03</span><div><h3>Chọn việc cần làm</h3><p>Xem vấn đề, đọc phản hồi gốc rồi quyết định cách xử lý.</p></div></li>
            </ol>
          </div>
        </div>
      </section>

      <section className="lp-proof" data-sc-act="flow" aria-labelledby="lp-proof-h">
        <div className="lp-wrap lp-proof__grid">
          <div>
            <h2 id="lp-proof-h" className="lp-h2">Biết điều gì đã được kiểm chứng.</h2>
            <p className="lp-proof__lede">Chứng từ, người duyệt và AI có vai trò khác nhau. Customer Radar hiển thị rõ cơ sở để bạn cân nhắc trước khi hành động.</p>
          </div>
          <dl className="lp-kinds">
            {EVIDENCE_KINDS.map((k) => (
              <div key={k.key} className="lp-kind">
                <dt><EvidenceSwatch kind={k.key} size={14} />{k.label}</dt>
                <dd>{k.hint}.</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* 5. VIỆC HÔM NAY: ba màn hình làm việc trượt ngang */}
      <section
        className={`lp-work ${reduced ? 'is-static' : ''}`}
        data-sc-act={reduced ? 'flow' : 'pan'}
        {...(reduced ? {} : { 'data-sc-span': '2.4' })}
        aria-labelledby="lp-work-h"
      >
        <div data-sc-stage="" className="lp-work__stage">
          <div className="lp-rail" {...(reduced ? {} : { 'data-sc-pan': '0.04' })}>
            <div className="lp-rail__head">
              <h2 id="lp-work-h" className="lp-h2">Mở ra là biết hôm nay làm gì.</h2>
              <p>Cảnh báo, đơn chốt từ livestream, phản hồi chờ duyệt gom vào một danh sách, việc gấp ở trên.</p>
            </div>
            <figure className="lp-shot">
              <img src={shot('today', theme)} width={SHOTS.today.w} height={SHOTS.today.h} loading="lazy" alt="Khối Việc hôm nay: năm việc xếp theo mức gấp, mỗi việc một nút xử lý." />
              <figcaption>Việc hôm nay</figcaption>
            </figure>
            <figure className="lp-shot">
              <img src={shot('live', theme)} width={SHOTS.live.w} height={SHOTS.live.h} loading="lazy" alt="Báo cáo sau livestream: doanh thu ước tính, doanh thu lỡ vì hết hàng, khiếu nại, việc cần làm cho phiên sau." />
              <figcaption>Báo cáo sau livestream</figcaption>
            </figure>
            <figure className="lp-shot">
              <img src={shot('insights', theme)} width={SHOTS.insights.w} height={SHOTS.insights.h} loading="lazy" alt="Bảng số liệu: phản hồi được tính, tỉ lệ tiêu cực, diễn biến theo tuần và theo kênh." />
              <figcaption>Bảng số liệu</figcaption>
            </figure>
            <p className="lp-rail__note">Ảnh chụp ứng dụng thật, kho mô phỏng, ngày {SNAPSHOT_DATE}.</p>
          </div>
        </div>
      </section>

      {/* 5b. GÓI DÙNG: ai trả tiền, trả bao nhiêu (giá dự kiến, chưa có khách trả tiền) */}
      <section className="lp-price" aria-labelledby="lp-price-h">
        <div className="lp-wrap">
          <h2 id="lp-price-h" className="lp-h2">Dành cho chủ shop bán online, nhất là shop có livestream.</h2>
          <p className="lp-price__lead">Giá dự kiến cho giai đoạn thử nghiệm với shop thật.</p>
          <ul className="lp-price__grid">
            {PLANS.map((p) => (
              <li key={p.name} className="lp-price__card">
                <h3 className="lp-price__name">{p.name}</h3>
                <p className="lp-price__amount">{p.price}<span>{p.unit}</span></p>
                <p className="lp-price__for">{p.for}</p>
                <ul className="lp-price__list">
                  {p.items.map((it) => <li key={it}>{it}</li>)}
                </ul>
              </li>
            ))}
          </ul>
          <p className="lp-price__more"><Link to="/bang-gia">So sánh đầy đủ các gói</Link></p>
        </div>
      </section>

      {/* 6. NGƯỜI LÀM RA */}
      <section className="lp-team" aria-labelledby="lp-team-h">
        <div className="lp-wrap lp-team__grid">
          <img className="lp-team__photo" src="/landing/nhom.webp" width={420} height={384} loading="lazy" alt={TEAM_ALT} />
          <div className="lp-team__text" data-sc-in="">
            <h2 id="lp-team-h" className="lp-h2">Đội ngũ phát triển Customer Radar.</h2>
            <p className="lp-team__school">Nhóm Customer Radar, Trường Đại học Công nghệ Thông tin (UIT).</p>
            <dl className="lp-team__rows">
              <div>
                <dt>Hàng trên, từ trái sang</dt>
                <dd>Nguyễn Thành Dũng, Phạm Văn Minh Phúc</dd>
              </div>
              <div>
                <dt>Hàng dưới, từ trái sang</dt>
                <dd>Nguyễn Ngọc Thanh Thảo, Nguyễn Triệu Vy, Lê Thị Thanh Thảo</dd>
              </div>
            </dl>
          </div>
        </div>
      </section>

      {/* Lời mời trải nghiệm, không lặp số liệu từ kho mô phỏng. */}
      <section className="lp-close" aria-labelledby="lp-close-h">
        <div className="lp-wrap lp-close__inner">
          <h2 id="lp-close-h" className="lp-h2">Bắt đầu từ điều khách hàng đang nói.</h2>
          <div className="lp-actions">
            <Button as={Link} to={cta.to} size="lg">
              {cta.label}
            </Button>
          </div>
          <p className="lp-foot">
            © 2026 Customer Radar. Được phát triển bởi đội LDS, Trường Đại học Công nghệ Thông tin.
          </p>
        </div>
      </section>
    </div>
  );
};

export default Landing;

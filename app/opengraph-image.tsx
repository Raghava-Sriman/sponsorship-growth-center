import { ImageResponse } from 'next/og';

export const alt = 'SponsorOS: what your sponsorship team should do this week';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#fbfbfc', color: '#14171c', padding: 72 }}>
        <div style={{ display: 'flex', fontSize: 40, fontWeight: 700 }}>Sponsor<span style={{ color: '#d9531e' }}>OS</span></div>
        <div style={{ display: 'flex', fontSize: 68, lineHeight: 1.15, maxWidth: 980 }}>Know what your fest sponsorship team should do this week.</div>
        <div style={{ display: 'flex', borderTop: '3px solid #14171c', paddingTop: 24, fontSize: 30, color: '#4f5763' }}>From first prospect to money received. A demonstration on synthetic data.</div>
      </div>
    ),
    size,
  );
}

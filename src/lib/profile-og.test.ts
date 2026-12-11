import { describe, expect, it } from 'vitest';

import { buildProfileOgHtml } from './profile-og';

describe('buildProfileOgHtml', () => {
  const base = {
    displayName: 'Jane Doe',
    initials: 'JD',
    headline: 'Staff Robotics Engineer',
    location: 'Sydney, Australia',
    skills: ['ROS2', 'C++', 'Python'],
    boardName: 'Robotics Jobs',
    hostname: 'robotics.example',
    avatarUrl: 'https://cdn.example.com/jane.png',
    fontFamily: "'Inter'",
  };

  it('renders avatar, display name, headline, location, skills, and footer', () => {
    const html = buildProfileOgHtml(base);
    expect(html).toContain('https://cdn.example.com/jane.png');
    expect(html).toContain('Jane Doe');
    expect(html).toContain('Staff Robotics Engineer');
    expect(html).toContain('Sydney, Australia');
    expect(html).toContain('ROS2');
    expect(html).toContain('Robotics Jobs · robotics.example');
  });

  it('falls back to initials when avatarUrl is null', () => {
    const html = buildProfileOgHtml({ ...base, avatarUrl: null });
    expect(html).not.toContain('<img');
    expect(html).toContain('JD');
  });

  it('caps skill/location pills to 4 and escapes HTML', () => {
    const html = buildProfileOgHtml({
      ...base,
      headline: '<script>x</script> & Lead',
      skills: ['One', 'Two', 'Three', 'Four', 'Five'],
    });
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt; &amp; Lead');
    expect(html).toContain('Three');
    expect(html).not.toContain('Four');
  });
});

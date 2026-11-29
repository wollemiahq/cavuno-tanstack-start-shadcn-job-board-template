// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Avatar, AvatarFallback, AvatarImage } from './avatar';

import { CompanyAvatar } from '@/components/board/company-avatar';

afterEach(cleanup);

describe('Avatar', () => {
  it('emits a real lazy/async <img> in SSR HTML alongside its initials fallback', () => {
    const html = renderToStaticMarkup(
      <CompanyAvatar
        name="TechNova Labs"
        logoUrl="https://cdn.example.com/technova.png"
        size="lg"
      />,
    );

    expect(html).toContain('<img');
    expect(html).toContain('src="https://cdn.example.com/technova.png"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
    expect(html).toContain('width="40"');
    expect(html).toContain('height="40"');
    expect(html).toContain('data-slot="avatar-fallback"');
  });

  it('hides the fallback once the image loads so transparent logos never show initials behind them', () => {
    const { container } = render(
      <Avatar>
        <AvatarImage src="https://cdn.example.com/logo.png" alt="Acme" />
        <AvatarFallback>AC</AvatarFallback>
      </Avatar>,
    );

    const img = screen.getByRole('img', { name: 'Acme' });
    expect(
      container.querySelector('[data-slot="avatar-fallback"]'),
    ).toBeInTheDocument();

    fireEvent.load(img);

    expect(
      container.querySelector('[data-slot="avatar-fallback"]'),
    ).not.toBeInTheDocument();
  });

  it('hides a broken image on error, preserves variant, and recovers on src change', () => {
    const { container, rerender } = render(
      <Avatar>
        <AvatarImage src="https://cdn.example.com/broken.png" alt="Acme" />
        <AvatarFallback variant="inverse">AC</AvatarFallback>
      </Avatar>,
    );

    fireEvent.error(screen.getByRole('img', { name: 'Acme' }));

    expect(screen.queryByRole('img', { name: 'Acme' })).not.toBeInTheDocument();
    const fallback = container.querySelector('[data-slot="avatar-fallback"]');
    expect(fallback).toHaveTextContent('AC');
    expect(fallback).toHaveAttribute('data-variant', 'inverse');

    rerender(
      <Avatar>
        <AvatarImage src="https://cdn.example.com/fixed.png" alt="Acme" />
        <AvatarFallback variant="inverse">AC</AvatarFallback>
      </Avatar>,
    );
    expect(screen.getByRole('img', { name: 'Acme' })).toHaveAttribute(
      'src',
      'https://cdn.example.com/fixed.png',
    );
  });
});

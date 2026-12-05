import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ContentCard } from '@/components/catalog/ContentCard';
import { AppProviders } from '@/store/auth-context';
import LoginPage from '@/app/login/page';
import { apiClient } from '@/services/api';
import type { ContentItem } from '@/types';

const sampleItem: ContentItem = {
  id: 'c-1',
  slug: 'neon-horizon-2099',
  title: 'Neon Horizon 2099',
  description: 'A rogue orbital systems architect uncovers a hidden consciousness.',
  synopsis: 'Full synopsis here',
  releaseYear: 2026,
  durationSeconds: 7420,
  language: 'en',
  ageRating: 'TV-14',
  contentType: 'MOVIE',
  publicationStatus: 'PUBLISHED',
  visibility: 'SUBSCRIBER_ONLY',
  requiredTier: 'PRO',
  isFeatured: true,
  popularityScore: 98.5,
};

describe('StreamSphere Frontend UI Components & Validation', () => {
  it('renders ContentCard with title, tier badge, duration, and recommendation reason', () => {
    render(<ContentCard item={sampleItem} reason="Matches your preferred genres (cyberpunk)" />);
    expect(screen.getByRole('heading', { name: 'Neon Horizon 2099' })).toBeInTheDocument();
    expect(screen.getByText('PRO')).toBeInTheDocument();
    expect(screen.getByText('2h 3m')).toBeInTheDocument();
    expect(screen.getByText('Matches your preferred genres (cyberpunk)')).toBeInTheDocument();
  });

  it('validates login form and submits credentials via API client', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        data: {
          accessToken: 'jwt-access',
          refreshToken: 'jwt-refresh',
          user: {
            id: 'u-1',
            email: 'viewer.pro@streamsphere.local',
            fullName: 'Liam Mercer',
            roles: ['VIEWER'],
            permissions: ['playback:stream'],
          },
        },
      },
    });

    render(
      <AppProviders>
        <LoginPage />
      </AppProviders>,
    );

    fireEvent.click(screen.getByText('Pro Viewer'));
    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        '/auth/login',
        expect.objectContaining({
          email: 'viewer.pro@streamsphere.local',
          password: 'StreamSphere123!',
        }),
      );
    });
    postSpy.mockRestore();
  });
});

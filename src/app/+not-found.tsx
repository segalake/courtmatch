import { Redirect } from 'expo-router';
import React from 'react';
import { useApp } from '../lib/store';

/** Unknown links (e.g. when hosted under another path) go to Home, or to onboarding on first launch. */
export default function NotFound() {
  const onboarded = useApp((s) => s.onboarded);
  return <Redirect href={onboarded ? '/' : '/onboarding'} />;
}

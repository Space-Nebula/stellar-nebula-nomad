import React from 'react';
import { CommunityHub, CommunityHubProps } from './CommunityHub';

export const ContentPlatform: React.FC<CommunityHubProps> = (props) => {
  return <CommunityHub initialTab="content" {...props} />;
};

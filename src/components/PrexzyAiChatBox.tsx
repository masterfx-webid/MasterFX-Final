import React from 'react';
import { MasterFxAiModal, MasterFxAiModalProps } from './MasterFxAiModal';

export type PrexzyAiChatBoxProps = MasterFxAiModalProps;

/**
 * Backward compatibility wrapper
 * The application officially uses MasterFX AI
 */
export const PrexzyAiChatBox: React.FC<PrexzyAiChatBoxProps> = (props) => {
  return <MasterFxAiModal {...props} />;
};

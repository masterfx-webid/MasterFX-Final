import React from 'react';

interface MetaTraderIconProps {
  className?: string;
  title?: string;
}

export const MetaTraderIcon: React.FC<MetaTraderIconProps> = ({
  className = 'w-4 h-4',
  title,
}) => {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      {/* Iconic 3-figure MetaTrader emblem rotated symmetrically around (12, 14.1) */}
      <g>
        <circle cx="12" cy="5.7" r="1.95" />
        <path d="M7.7 10.7C9.0 8.8 10.4 8.2 12 8.2C13.6 8.2 15.0 8.8 16.3 10.7C16.6 11.2 16.0 11.8 15.3 11.4C14.4 10.9 13.6 10.6 13.0 10.6L12 12.1L11.0 10.6C10.4 10.6 9.6 10.9 8.7 11.4C8.0 11.8 7.4 11.2 7.7 10.7Z" />
      </g>
      <g transform="rotate(120 12 14.1)">
        <circle cx="12" cy="5.7" r="1.95" />
        <path d="M7.7 10.7C9.0 8.8 10.4 8.2 12 8.2C13.6 8.2 15.0 8.8 16.3 10.7C16.6 11.2 16.0 11.8 15.3 11.4C14.4 10.9 13.6 10.6 13.0 10.6L12 12.1L11.0 10.6C10.4 10.6 9.6 10.9 8.7 11.4C8.0 11.8 7.4 11.2 7.7 10.7Z" />
      </g>
      <g transform="rotate(240 12 14.1)">
        <circle cx="12" cy="5.7" r="1.95" />
        <path d="M7.7 10.7C9.0 8.8 10.4 8.2 12 8.2C13.6 8.2 15.0 8.8 16.3 10.7C16.6 11.2 16.0 11.8 15.3 11.4C14.4 10.9 13.6 10.6 13.0 10.6L12 12.1L11.0 10.6C10.4 10.6 9.6 10.9 8.7 11.4C8.0 11.8 7.4 11.2 7.7 10.7Z" />
      </g>
    </svg>
  );
};

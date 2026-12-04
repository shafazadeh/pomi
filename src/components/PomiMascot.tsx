import React, { useState } from 'react';

export type PomiMood = 'ready' | 'focus' | 'completed' | 'break' | 'empty';

interface PomiMascotProps {
  mood: PomiMood;
  size?: number;
  className?: string;
}

export const PomiMascot: React.FC<PomiMascotProps> = ({
  mood,
  size = 56,
  className = '',
}) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Subtle warm ambient halo */}
      <circle
        cx="32"
        cy="35"
        r="24"
        fill={mood === 'break' ? '#65A875' : '#FF6347'}
        fillOpacity="0.1"
      />

      {/* Headphones arc for Focus Mode */}
      {mood === 'focus' && (
        <path
          d="M12 34C12 20.5 21 12 32 12C43 12 52 20.5 52 34"
          stroke="#4A423D"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      )}

      {/* Tomato body */}
      <path
        d="M32 18C20 18 13 25 13 35.5C13 46.5 21 53 32 53C43 53 51 46.5 51 35.5C51 25 44 18 32 18Z"
        fill="#FF6347"
      />
      {/* Gentle top highlight */}
      <ellipse
        cx="23"
        cy="27"
        rx="4.2"
        ry="2.2"
        transform="rotate(-24 23 27)"
        fill="#FFFFFF"
        fillOpacity="0.45"
      />

      {/* Green Leaf Crown & Stem */}
      <path
        d="M32 19C32 19 26 14 21 16.5C24 19 28 20.5 32 19Z"
        fill="#65A875"
      />
      <path
        d="M32 19C32 19 38 14 43 16.5C40 19 36 20.5 32 19Z"
        fill="#65A875"
      />
      <path
        d="M32 19C32 19 28 21.5 25 23.5C28.5 23 31 21 32 19Z"
        fill="#539363"
      />
      <path
        d="M32 19C32 19 36 21.5 39 23.5C35.5 23 33 21 32 19Z"
        fill="#539363"
      />
      <path
        d="M32 19C32 15.5 33.2 12.5 35 11.5"
        stroke="#4D8A5B"
        strokeWidth="2.8"
        strokeLinecap="round"
      />

      {/* Headphone ear cups for Focus Mode */}
      {mood === 'focus' && (
        <>
          <rect x="8.5" y="29" width="5.5" height="12" rx="2.75" fill="#292D32" />
          <rect x="50" y="29" width="5.5" height="12" rx="2.75" fill="#292D32" />
          <rect x="9.8" y="31.5" width="2" height="7" rx="1" fill="#FF9B85" />
          <rect x="52.2" y="31.5" width="2" height="7" rx="1" fill="#FF9B85" />
        </>
      )}

      {/* Rosy Cheeks */}
      <ellipse cx="20.5" cy="39" rx="3" ry="1.8" fill="#FF9B85" fillOpacity="0.7" />
      <ellipse cx="43.5" cy="39" rx="3" ry="1.8" fill="#FF9B85" fillOpacity="0.7" />

      {/* Eyes & Mouth per mood */}
      {(mood === 'ready' || mood === 'empty') && (
        <>
          <path
            d="M22.5 34.5C23.3 32.8 25.7 32.8 26.5 34.5"
            stroke="#292D32"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M37.5 34.5C38.3 32.8 40.7 32.8 41.5 34.5"
            stroke="#292D32"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M28.5 39C29.5 41.5 34.5 41.5 35.5 39"
            stroke="#292D32"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </>
      )}

      {mood === 'focus' && (
        <>
          <circle cx="24.5" cy="34.5" r="2" fill="#292D32" />
          <circle cx="39.5" cy="34.5" r="2" fill="#292D32" />
          <path
            d="M29.5 40H34.5"
            stroke="#292D32"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </>
      )}

      {mood === 'completed' && (
        <>
          <path
            d="M22 35C23 32.5 26 32.5 27 35"
            stroke="#292D32"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M37 35C38 32.5 41 32.5 42 35"
            stroke="#292D32"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
          <path
            d="M27.5 38.5C28.5 43.2 35.5 43.2 36.5 38.5H27.5Z"
            fill="#292D32"
          />
          <path
            d="M29.5 41C31 40 33 40 34.5 41C33.5 42.3 30.5 42.3 29.5 41Z"
            fill="#FF9B85"
          />
          {/* Celebration accents */}
          <path d="M12 19L15 21" stroke="#D99B26" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M52 19L49 21" stroke="#65A875" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="16" cy="14" r="1.7" fill="#65A875" />
          <circle cx="48" cy="14" r="1.7" fill="#D99B26" />
        </>
      )}

      {mood === 'break' && (
        <>
          <path
            d="M22.5 34.5C23.5 33 25.5 33 26.5 34.5"
            stroke="#292D32"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M37.5 34.5C38.5 33 40.5 33 41.5 34.5"
            stroke="#292D32"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M29 39.2C30.2 41 33.8 41 35 39.2"
            stroke="#292D32"
            strokeWidth="2"
            strokeLinecap="round"
          />
          {/* Warm tea cup */}
          <rect x="44" y="42" width="11" height="9" rx="2.5" fill="#FFFFFF" stroke="#65A875" strokeWidth="1.8" />
          <path d="M55 44.5H56.5C57.6 44.5 58.2 45.3 58.2 46.5C58.2 47.7 57.6 48.5 56.5 48.5H55" stroke="#65A875" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M47.5 39.5C47.5 38 48.5 37.5 48.5 36" stroke="#65A875" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M51 39.5C51 38 52 37.5 52 36" stroke="#65A875" strokeWidth="1.4" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
};

interface PomiMiniTomatoProps {
  size?: number;
  completed?: boolean;
}

export const PomiMiniTomato: React.FC<PomiMiniTomatoProps> = ({
  size = 18,
  completed = true,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    className="shrink-0"
  >
    <path
      d="M12 6C7.5 6 4.5 8.8 4.5 13C4.5 17.5 7.7 20.5 12 20.5C16.3 20.5 19.5 17.5 19.5 13C19.5 8.8 16.5 6 12 6Z"
      fill={completed ? '#FF6347' : 'currentColor'}
      fillOpacity={completed ? 1 : 0.16}
    />
    <path
      d="M12 6.5C12 6.5 9.5 4.3 7.5 5.3C8.8 6.5 10.4 7 12 6.5Z"
      fill={completed ? '#65A875' : 'currentColor'}
      fillOpacity={completed ? 1 : 0.28}
    />
    <path
      d="M12 6.5C12 6.5 14.5 4.3 16.5 5.3C15.2 6.5 13.6 7 12 6.5Z"
      fill={completed ? '#65A875' : 'currentColor'}
      fillOpacity={completed ? 1 : 0.28}
    />
    <path
      d="M12 6.5C12 5 12.6 3.8 13.5 3.2"
      stroke={completed ? '#539363' : 'currentColor'}
      strokeOpacity={completed ? 1 : 0.3}
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
);

export const PomiBrandIcon: React.FC<{ className?: string }> = ({
  className = 'w-9 h-9',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return <PomiMascot mood="ready" size={36} className={className} />;
  }

  return (
    <img
      src="/assets/aistudio/image_4c2ce331.png"
      alt="Pomi"
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className={`${className} rounded-[12px] object-cover shrink-0 shadow-xs`}
    />
  );
};

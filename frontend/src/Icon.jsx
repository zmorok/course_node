import React from 'react';

// подобранные SVG-иконки Heroicons; встроенный рендеринг сохраняет currentColor в обеих темах
const sources = import.meta.glob('./assets/icons/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
});

export function Icon({ name, className = '' }) {
  const source = sources[`./assets/icons/${name}.svg`];

  if (!source) {
    return null;
  }

  return (
    <span
      className={`icon ${className}`}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: source }}
    />
  );
}

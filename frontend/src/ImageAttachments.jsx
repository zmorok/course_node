import { t, locale } from './i18n.js';
import React, { useState } from 'react';
import { IMAGE_ACCEPT, uploadImage } from './files.js';
import { FileLink } from './PortfolioPanel.jsx';
import { ErrorMessage, AutoScrollList } from './Ui.jsx';

export function ImageAttachments({
  files = [],
  onChange,
  disabled = false,
  onBusy = () => {},
  onUploaded = () => {},
  onRemoved = () => {},
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function upload(event) {
    const file = event.target.files?.[0];

    event.target.value = '';

    if (!file) {
      return;
    }

    setBusy(true);
    onBusy(true);
    setError(null);

    try {
      const saved = await uploadImage(file);

      onUploaded(saved);
      onChange([...files, saved]);
    } catch (problem) {
      setError(problem);
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  return (
    <div className="portfolio-attachments">
      <h3>
        {t('Изображения: ')}
        {files.length}/8
      </h3>
      {files.length > 0 && (
        <AutoScrollList className="attachment-rows-scroll" count={files.length}>
          {files.map((file) => (
            <div className="attachment-row" key={file.id}>
              <FileLink file={file} privateFile />
              <button
                className="text-button"
                type="button"
                disabled={busy || disabled}
                onClick={() => {
                  onRemoved(file);
                  onChange(files.filter((item) => item.id !== file.id));
                }}
              >
                {t('Убрать изображение')}
              </button>
            </div>
          ))}
        </AutoScrollList>
      )}
      <label className="upload-label">
        {busy ? t('Загружаем…') : t('Добавить изображение')}
        <input
          type="file"
          accept={IMAGE_ACCEPT}
          disabled={busy || disabled || files.length >= 8}
          onChange={upload}
        />
      </label>
      <p className="profile-help">{t('PNG, JPEG, WebP, GIF, BMP. До 10 МБ на файл.')}</p>
      <ErrorMessage error={error} />
    </div>
  );
}

import { useEffect, useState } from 'react';

export function createUseMediaUploadLimit(reactHooks) {
  return function useMediaUploadLimit(axiosRequest) {
    const [fileSizeMB, setFileSizeMB] = reactHooks.useState(null);

    reactHooks.useEffect(() => {
      let active = true;
      axiosRequest.get('/media/upload-limit').then(({ data }) => {
        if (active && Number.isSafeInteger(data?.fileSizeMB) && data.fileSizeMB > 0) {
          setFileSizeMB(data.fileSizeMB);
        }
      }).catch(() => {});
      return () => { active = false; };
    }, [axiosRequest]);

    return fileSizeMB;
  };
}

export const useMediaUploadLimit = createUseMediaUploadLimit({ useEffect, useState });

export function formatMediaUploadLimit(fileSizeMB) {
  return fileSizeMB ? ` · Max ${fileSizeMB} MB per file` : '';
}

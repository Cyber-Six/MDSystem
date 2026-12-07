import { useEffect, useState } from 'react';
import { createUseMediaUploadLimit } from '@mdsystem/core/validation/use-media-upload-limit';

export { formatMediaUploadLimit } from '@mdsystem/core/validation/use-media-upload-limit';

// Use the React instance that renders the native screens.
export const useMediaUploadLimit = createUseMediaUploadLimit({ useEffect, useState });

import AnnouncementImage, { createAnnouncementImageCache } from '@mdsystem/core/web/authenticated-announcement-image';
import { axiosRequest } from '../../../packages-core-adapter';

const cache = createAnnouncementImageCache(axiosRequest);

export default function AuthenticatedAnnouncementImage(props) {
  return <AnnouncementImage {...props} cache={cache} />;
}

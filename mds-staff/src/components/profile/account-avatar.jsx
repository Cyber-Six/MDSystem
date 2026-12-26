import { createAccountAvatar } from '../../../../packages/core/src/web/account-avatar';
import { axiosRequest } from '../../packages-core-adapter';

export default createAccountAvatar(axiosRequest);

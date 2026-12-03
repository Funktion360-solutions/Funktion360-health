import type {NextConfig} from "next";
const config:NextConfig={async headers(){return [{source:"/:path*",headers:[{key:"Content-Security-Policy",value:"frame-ancestors 'self'"},{key:"X-Frame-Options",value:"SAMEORIGIN"}]}]}};
export default config;

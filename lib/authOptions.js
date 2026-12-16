import CredentialsProvider from 'next-auth/providers/credentials';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import Department from '@/models/Department';
import Team from '@/models/Team';

function toIdString(value) {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (value._id) return value._id.toString();
  return value.toString();
}

export const authOptions = {
  providers: [
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
        role: { label: 'Role', type: 'text' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error('Email and password are required');
        }

        try {
          await connectDB();
        } catch {
          throw new Error('Authentication service unavailable');
        }

        const normalizedEmail = String(credentials.email).trim().toLowerCase();
        const user = await User.findOne({ email: normalizedEmail }).populate('department team');

        if (!user) {
          throw new Error('Invalid email or password');
        }

        if (user.approvalStatus === 'rejected') {
          throw new Error('Account registration was rejected');
        }

        if (!user.isActive) {
          throw new Error('Account pending admin approval or deactivated');
        }

        if (credentials.role && credentials.role !== user.role) {
          const portalLabel =
            user.role === 'admin'
              ? 'Admin'
              : user.role === 'team-leader'
              ? 'Team Leader'
              : 'Employee';
          throw new Error(`Please log in through the ${portalLabel} Portal`);
        }

        const isPasswordValid = await user.comparePassword(String(credentials.password));
        if (!isPasswordValid) {
          throw new Error('Invalid email or password');
        }

        await User.findByIdAndUpdate(user._id, { lastLogin: new Date() });

        return {
          id: user._id.toString(),
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          fullName: user.fullName,
          role: user.role,
          department: user.department
            ? {
                _id: toIdString(user.department),
                name: user.department.name,
                code: user.department.code,
              }
            : null,
          team: user.team
            ? {
                _id: toIdString(user.team),
                name: user.team.name,
                code: user.team.code,
              }
            : null,
          departmentId: toIdString(user.department),
          teamId: toIdString(user.team),
          employeeId: user.employeeId,
          position: user.position,
          permissions: Array.isArray(user.permissions) ? user.permissions : [],
          profileImage: user.profileImage,
          tokenVersion: user.tokenVersion ?? 0,
        };
      },
    }),
  ],
  session: {
    strategy: 'jwt',
    maxAge: 24 * 60 * 60, // 24 hours
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.permissions = user.permissions;
        token.department = user.department;
        token.team = user.team;
        token.departmentId = user.departmentId;
        token.teamId = user.teamId;
        token.employeeId = user.employeeId;
        token.position = user.position;
        token.profileImage = user.profileImage;
        token.firstName = user.firstName;
        token.lastName = user.lastName;
        token.fullName = user.fullName;
        token.tokenVersion = user.tokenVersion ?? 0;
        token.invalidated = false;
        return token;
      }

      // Re-verify active status, role, permissions, and tokenVersion against DB
      // so deactivated or modified users cannot retain revoked JWT privileges.
      if (token?.sub) {
        try {
          await connectDB();
          const dbUser = await User.findById(token.sub)
            .select('role permissions department team isActive approvalStatus tokenVersion position profileImage firstName lastName employeeId')
            .populate('department team');

          if (
            !dbUser ||
            !dbUser.isActive ||
            dbUser.approvalStatus === 'rejected' ||
            (dbUser.tokenVersion ?? 0) !== (token.tokenVersion ?? 0)
          ) {
            token.invalidated = true;
            return token;
          }

          token.role = dbUser.role;
          token.permissions = Array.isArray(dbUser.permissions) ? dbUser.permissions : [];
          token.departmentId = toIdString(dbUser.department);
          token.teamId = toIdString(dbUser.team);
          token.department = dbUser.department
            ? {
                _id: toIdString(dbUser.department),
                name: dbUser.department.name,
                code: dbUser.department.code,
              }
            : null;
          token.team = dbUser.team
            ? {
                _id: toIdString(dbUser.team),
                name: dbUser.team.name,
                code: dbUser.team.code,
              }
            : null;
          token.position = dbUser.position;
          token.profileImage = dbUser.profileImage;
          token.firstName = dbUser.firstName;
          token.lastName = dbUser.lastName;
          token.fullName = dbUser.fullName;
          token.employeeId = dbUser.employeeId;
          token.invalidated = false;
        } catch {
          // Do not grant claims blindly if DB check fails; fail closed on API layer via authz.
          token.invalidated = true;
        }
      }

      return token;
    },
    async session({ session, token }) {
      if (!token || token.invalidated) {
        return null;
      }
      if (session?.user) {
        session.user.id = token.sub;
        session.user.role = token.role;
        session.user.permissions = token.permissions;
        session.user.department = token.department;
        session.user.team = token.team;
        session.user.departmentId = token.departmentId;
        session.user.teamId = token.teamId;
        session.user.employeeId = token.employeeId;
        session.user.position = token.position;
        session.user.profileImage = token.profileImage;
        session.user.firstName = token.firstName;
        session.user.lastName = token.lastName;
        session.user.fullName = token.fullName;
        session.user.tokenVersion = token.tokenVersion ?? 0;
      }
      return session;
    },
    async redirect({ url, baseUrl }) {
      if (url.startsWith('/')) {
        return `${baseUrl}${url}`;
      }
      try {
        if (new URL(url).origin === baseUrl) {
          return url;
        }
      } catch {
        // ignore invalid redirect URLs
      }
      return baseUrl;
    },
  },
  pages: {
    signIn: '/auth/login',
    error: '/auth/login',
  },
  cookies: {
    sessionToken: {
      name:
        process.env.NODE_ENV === 'production' && String(process.env.NEXTAUTH_URL || '').startsWith('https://')
          ? '__Secure-next-auth.session-token'
          : 'next-auth.session-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure:
          process.env.NODE_ENV === 'production' &&
          String(process.env.NEXTAUTH_URL || '').startsWith('https://'),
      },
    },
    callbackUrl: {
      name:
        process.env.NODE_ENV === 'production' && String(process.env.NEXTAUTH_URL || '').startsWith('https://')
          ? '__Secure-next-auth.callback-url'
          : 'next-auth.callback-url',
      options: {
        sameSite: 'lax',
        path: '/',
        secure:
          process.env.NODE_ENV === 'production' &&
          String(process.env.NEXTAUTH_URL || '').startsWith('https://'),
      },
    },
    csrfToken: {
      name:
        process.env.NODE_ENV === 'production' && String(process.env.NEXTAUTH_URL || '').startsWith('https://')
          ? '__Host-next-auth.csrf-token'
          : 'next-auth.csrf-token',
      options: {
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure:
          process.env.NODE_ENV === 'production' &&
          String(process.env.NEXTAUTH_URL || '').startsWith('https://'),
      },
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
  debug: false,
};

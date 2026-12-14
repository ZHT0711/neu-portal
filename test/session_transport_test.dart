import 'dart:async';
import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:neu_portal/core/models.dart';
import 'package:neu_portal/core/portal_client.dart';
import 'package:neu_portal/core/webvpn.dart';

const _profile = PortalUser(
  uid: '42',
  name: '同学',
  sid: '20260042',
  identity: '学生',
  department: '计算机学院',
  email: '',
  avatarUrl: '',
);
String get _html =>
    'window.userInfoDSL = ${jsonEncode(_profile.toInfoJson())};';

void main() {
  test(
    'public portal reads skip unreachable campus probes and VPN exchange',
    () async {
      final requests = <Uri>[];
      final client = PortalClient(
        httpClient: MockClient((request) async {
          requests.add(request.url);
          expect(request.url.host, 'personal.neu.edu.cn');
          return http.Response('{"e":0,"d":{"list":[]}}', 200);
        }),
      );
      addTearDown(client.dispose);
      await Future.wait([
        client.fetchApps(),
        client.fetchApps(),
        client.fetchHotSearch(),
      ]);
      expect(requests, hasLength(3));
      expect(client.webvpnOn, isFalse);
    },
  );

  test(
    'password login reaches public CAS without waiting on internal hosts',
    () async {
      final requests = <http.Request>[];
      final client = PortalClient(
        httpClient: MockClient((request) async {
          requests.add(request);
          if (request.url.host == 'pass.neu.edu.cn') {
            if (request.method == 'GET') {
              return http.Response(
                '<input name="lt" value="test-lt">'
                '<input name="execution" value="e1s1">',
                200,
              );
            }
            expect(request.bodyFields['rsa'], isNotEmpty);
            expect(request.body, isNot(contains('test-password')));
            return http.Response(
              '',
              302,
              headers: {
                'location': '${PortalClient.portalBase}/',
                'set-cookie':
                    'CASTGC=cas; Domain=.neu.edu.cn; Path=/; Secure; HttpOnly',
              },
            );
          }
          expect(request.url.host, 'personal.neu.edu.cn');
          expect(request.headers['cookie'], contains('CASTGC=cas'));
          return http.Response(
            _html,
            200,
            request: request,
            headers: {
              'content-type': 'text/html; charset=utf-8',
              'set-cookie': 'SESS_ID=live; Path=/; Secure',
            },
          );
        }),
      );
      addTearDown(client.dispose);
      expect(
        (await client.login('20260042', 'test-password')).sid,
        _profile.sid,
      );
      expect(requests, hasLength(3));
      expect(client.hasCasSession, isTrue);
      expect(client.isLoggedIn, isTrue);
    },
  );

  test(
    'staggered rejected API responses reuse the completed CAS renewal',
    () async {
      final delayedRejection = Completer<http.Response>();
      var appReads = 0, portalReads = 0, casReads = 0;
      final client = PortalClient(
        httpClient: MockClient((request) async {
          if (request.url.path.endsWith('/getApp')) {
            appReads++;
            if (appReads == 1) return http.Response('', 401);
            if (appReads == 2) return delayedRejection.future;
            expect(request.headers['cookie'], contains('SESS_ID=renewed'));
            return http.Response('{"e":0,"d":{"list":[]}}', 200);
          }
          if (request.url.host == 'pass.neu.edu.cn') {
            casReads++;
            expect(request.headers['cookie'], contains('CASTGC=retained'));
            return http.Response(
              '',
              302,
              headers: {
                'location': PortalClient.portalBase,
                'set-cookie':
                    'SESS_ID=renewed; Domain=.neu.edu.cn; Path=/; Secure',
              },
            );
          }
          portalReads++;
          return request.headers['cookie']?.contains('SESS_ID=renewed') == true
              ? http.Response(
                  _html,
                  200,
                  headers: {'content-type': 'text/html; charset=utf-8'},
                )
              : http.Response('', 401);
        }),
      );
      addTearDown(client.dispose);
      client.cookies.absorbRaw(
        Uri.parse(PortalClient.passBase),
        'CASTGC=retained; Domain=.neu.edu.cn; Path=/; Secure; HttpOnly',
      );
      final first = client.fetchApps();
      final second = client.fetchApps();
      expect(await first, isEmpty);
      delayedRejection.complete(http.Response('', 401));
      expect(await second, isEmpty);
      expect(appReads, 4);
      expect(casReads, 1);
      expect(portalReads, 2);
    },
  );

  test('an actual portal redirect establishes the gateway fallback', () async {
    final requests = <Uri>[];
    final client = PortalClient(
      httpClient: MockClient((request) async {
        requests.add(request.url);
        if (request.url.host == 'personal.neu.edu.cn') {
          return http.Response(
            '',
            302,
            headers: {'location': WebVPN.wrap(request.url.toString())},
          );
        }
        expect(request.url.host, 'webvpn.neu.edu.cn');
        return http.Response('{"e":0,"d":{"list":[]}}', 200);
      }),
    );
    addTearDown(client.dispose);
    await client.fetchApps();
    expect(requests.map((uri) => uri.host), [
      'personal.neu.edu.cn',
      'webvpn.neu.edu.cn',
    ]);
    expect(client.portalUsesWebVPN, isTrue);
    expect(
      client.maybeWrap(PortalClient.portalBase),
      WebVPN.wrap(PortalClient.portalBase),
    );
  });

  for (final status in [403, 502]) {
    test('a direct portal $status reuses a saved gateway without reauthentication', () async {
      final requests = <Uri>[];
      final client = PortalClient(httpClient: MockClient((request) async {
        requests.add(request.url);
        if (request.url.host == 'personal.neu.edu.cn') {
          return http.Response('temporarily blocked', status, request: request);
        }
        expect(request.url.host, 'webvpn.neu.edu.cn');
        expect(request.headers['cookie'], contains('wengine_vpn_ticket=saved'));
        if (request.url.path.endsWith('/getApp')) {
          return http.Response('{"e":0,"d":{"list":[]}}', 200, request: request);
        }
        return http.Response(_html, 200, request: request,
            headers: {'content-type': 'text/html; charset=utf-8'});
      }));
      addTearDown(client.dispose);
      client.cookies.absorbRaw(Uri.parse(PortalClient.passBase),
          'CASTGC=saved; Domain=.neu.edu.cn; Path=/; Secure');
      client.cookies.absorbRaw(Uri.parse(WebVPN.base),
          'wengine_vpn_ticket=saved; Path=/; Secure');
      expect(await client.fetchApps(), isEmpty);
      expect((await client.fetchUserInfo()).sid, _profile.sid);
      expect(requests.first.host, 'personal.neu.edu.cn');
      expect(requests.skip(1).every((uri) => uri.host == 'webvpn.neu.edu.cn'), isTrue);
    });
  }

  test(
    'data cards use at most four concurrent reads and keep server ordering',
    () async {
      final gates = {
        for (var i = 0; i < 9; i++) '$i': Completer<http.Response>(),
      };
      final firstWave = Completer<void>();
      final secondWave = Completer<void>();
      var active = 0, peak = 0, reads = 0;
      final client = PortalClient(
        httpClient: MockClient((request) async {
          if (request.url.path.endsWith('/items')) {
            return http.Response(
              jsonEncode({
                'e': 0,
                'd': {
                  'data': [
                    for (var i = 0; i < 9; i++) {'id': '$i', 'name': '卡片$i'},
                  ],
                },
              }),
              200,
              headers: {'content-type': 'application/json; charset=utf-8'},
            );
          }
          active++;
          reads++;
          if (active > peak) peak = active;
          if (reads == 4) firstWave.complete();
          if (reads == 8) secondWave.complete();
          try {
            return await gates[request.url.queryParameters['id']]!.future;
          } finally {
            active--;
          }
        }),
      );
      addTearDown(client.dispose);
      final result = client.fetchDataCards();
      await firstWave.future;
      expect(reads, 4);
      for (var i = 3; i >= 0; i--) {
        gates['$i']!.complete(
          http.Response('{"e":0,"d":{"data":{"value":"$i"}}}', 200),
        );
      }
      await secondWave.future;
      expect(reads, 8);
      for (var i = 4; i < 9; i++) {
        gates['$i']!.complete(
          i == 5
              ? http.Response('unavailable', 503)
              : http.Response('{"e":0,"d":{"data":{"value":"$i"}}}', 200),
        );
      }
      final cards = await result;
      expect(peak, 4);
      expect(cards.map((card) => card.name), [
        for (var i = 0; i < 9; i++) '卡片$i',
      ]);
      expect(cards.map((card) => card.value), [
        '0',
        '1',
        '2',
        '3',
        '4',
        '—',
        '6',
        '7',
        '8',
      ]);
    },
  );
}

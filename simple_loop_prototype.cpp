// Simple Loop proof-of-concept, not a production generator.
// Compile: g++ -std=c++17 -O3 simple_loop_prototype.cpp -o simple_loop
// Reproduce: ./simple_loop random 10 12 3000
// Reproduce: ./simple_loop anneal 10 12 40000
// Reproduce: ./simple_loop anneal 12 18 40000
// Even square boards only for anneal; fixed seeds for reproducibility.
// Search budget: 5000 DFS nodes per verification; timeout is NOT uniqueness.
#include <bits/stdc++.h>
using namespace std;
struct Solver {int H,W,N,M,active,nodes=0,limit=5000,count=0,rootforced=0; bool timeout=false; vector<int>b, u,v; vector<vector<int>>adj; vector<int>sol; Solver(int h,int w,vector<int> b):H(h),W(w),N(h*w),b(b),adj(N){active=N-accumulate(b.begin(),b.end(),0); for(int i=0;i<N;i++)if(!b[i])for(int j:{i+1,i+W})if(j<N&&!b[j]&&(j!=i+1||i/W==j/W)){int e=u.size();u.push_back(i);v.push_back(j);adj[i].push_back(e);adj[j].push_back(e);}M=u.size();}
int find(vector<int>&p,int x){while(p[x]>=0)x=p[x];return x;}
bool prop(vector<int>&s){bool change=true;while(change){change=false;for(int i=0;i<N;i++)if(!b[i]){int on=0,unk=0;for(int e:adj[i]){on+=s[e]==1;unk+=s[e]<0;}if(on>2||on+unk<2)return false;if(unk&&(on==2||on+unk==2))for(int e:adj[i])if(s[e]<0){s[e]=(on==2?0:1);change=true;}}
vector<int>p(N,-1);for(int e=0;e<M;e++)if(s[e]==1){int a=find(p,u[e]),c=find(p,v[e]);if(a==c){if(-p[a]!=active)return false;}else{if(p[a]>p[c])swap(a,c);p[a]+=p[c];p[c]=a;}}
for(int e=0;e<M;e++)if(s[e]<0){int a=find(p,u[e]),c=find(p,v[e]);if(a==c&&-p[a]<active){s[e]=0;change=true;}}
} vector<int>seen(N); int start=find_if(b.begin(),b.end(),[](int x){return !x;})-b.begin(); if(start==N)return false;vector<int>q{start};seen[start]=1;for(int k=0;k<(int)q.size();k++)for(int e:adj[q[k]])if(s[e]!=0){int t=u[e]^v[e]^q[k];if(!seen[t])seen[t]=1,q.push_back(t);}return q.size()==active;}
void dfs(vector<int>s){if(count>=2||timeout)return;if(++nodes>limit){timeout=true;return;}if(!prop(s))return;if(nodes==1)rootforced=M-std::count(s.begin(),s.end(),-1);int best=-1,score=99;for(int i=0;i<N;i++)if(!b[i]){int on=0,unk=0,e0=-1;for(int e:adj[i]){on+=s[e]==1;if(s[e]<0)unk++,e0=e;}if(unk){int x=unk==2?2:unk==3?3:6;if(x<score)score=x,best=e0;}}if(best<0){count++;if(count==1)sol=s;return;}s[best]=1;dfs(s);s[best]=0;dfs(s);}
void run(){dfs(vector<int>(M,-1));}};
int random_experiment(int argc,char**argv){int H=atoi(argv[1]),W=H,k=atoi(argv[2]),trials=atoi(argv[3]);mt19937 rng(1437);vector<int> a,c;for(int i=0;i<H*W;i++)((i/W+i%W)%2?a:c).push_back(i);int cnt[4]={};long long nodes=0;for(int t=0;t<trials;t++){shuffle(a.begin(),a.end(),rng);shuffle(c.begin(),c.end(),rng);vector<int>b(H*W);for(int i=0;i<k/2;i++)b[a[i]]=1,b[c[i]]=1;Solver s(H,W,b);s.run();cnt[s.timeout?3:s.count]++;nodes+=s.nodes;if(s.count==1&&!s.timeout&&cnt[1]<=2){cerr<<"found trial "<<t<<" nodes "<<s.nodes<<" forced "<<s.rootforced<<"/"<<s.M<<"\n";for(int r=0;r<H;r++){for(int j=0;j<W;j++)cerr<<(b[r*W+j]?'#':'.');cerr<<"\n";}}}cout<<H<<" "<<k<<" "<<trials<<" zero unique multiple timeout: ";for(int n:cnt)cout<<n<<" ";cout<<"nodes "<<nodes<<"\n";return 0;}

struct Loop {int n; vector<int> g; Loop(int n):n(n),g(n*n) {vector<int>p;for(int i=0;i<n;i++)p.push_back(i);for(int r=1;r<n;r++){if(r%2)for(int c=n-1;c>=1;c--)p.push_back(r*n+c);else for(int c=1;c<n;c++)p.push_back(r*n+c);}for(int r=n-1;r>=1;r--)p.push_back(r*n);for(int i=0;i<(int)p.size();i++)toggle(p[i],p[(i+1)%p.size()]);}int dir(int a,int b){int d=b-a;return d==1?0:d==n?1:d==-1?2:3;}void toggle(int a,int b){int d=dir(a,b);g[a]^=1<<d;g[b]^=1<<((d+2)%4);}bool edge(int a,int b){return g[a]&(1<<dir(a,b));}bool flip(int r,int c){int p[4]={r*n+c,r*n+c+1,(r+1)*n+c+1,(r+1)*n+c};int k=0;for(int i=0;i<4;i++)k+=edge(p[i],p[(i+1)%4]);if(k==0||k==4)return false;int empty=0;for(int i=0;i<4;i++)empty+=g[p[i]]==0;if(k==1&&empty!=2)return false;if(k==2&&empty!=1)return false;if(k==3&&empty!=0)return false; // middle vertices automatically degree two
for(int i=0;i<4;i++)toggle(p[i],p[(i+1)%4]);return true;}
vector<int> black(){vector<int>b;for(int x:g)b.push_back(!x);return b;}};
int anneal_experiment(int argc,char**argv){int n=atoi(argv[1]), target=atoi(argv[2]), steps=atoi(argv[3]);mt19937 rng(2134);uniform_real_distribution<double> U(0,1);int best=99999,found=0;for(int rep=0;rep<10;rep++){Loop l(n);int old=1000000;for(int i=0;i<steps;i++){Loop t=l;bool f=false;for(int j=0;j<30&&!f;j++)f=t.flip(rng()%(n-1),rng()%(n-1));if(!f)continue;auto b=t.black();int k=accumulate(b.begin(),b.end(),0);if(k>target+4)continue;Solver s(n,n,b);vector<int> st(s.M,-1);if(!s.prop(st)){cerr<<"invalid loop\n";return 1;}int unk=std::count(st.begin(),st.end(),-1);int score=unk+max(0,k-target)*20+max(0,target-k)*2;double temp=0.8+7.0*(1.0-double(i%10000)/10000);if(score<=old||U(rng)<exp(double(old-score)/temp)){l=t;old=score;}if(score<best){best=score;cerr<<"best "<<best<<" k="<<k<<" unk="<<unk<<" at "<<rep<<":"<<i<<"\n";}if(k<=target&&(unk<=8||i%1000==0)){s.run();if(s.count==1&&!s.timeout){cout<<"unique k="<<k<<" unknown="<<unk<<" nodes="<<s.nodes<<" at "<<rep<<":"<<i<<"\n";for(int r=0;r<n;r++){for(int c=0;c<n;c++)cout<<(b[r*n+c]?'#':'.');cout<<"\n";}return 0;}}}}cout<<"No unique puzzle found in budget.\n";return 2;}


int main(int argc, char** argv) {
    if (argc != 5) { cerr << "usage: simple_loop random|anneal SIZE BLACK_COUNT TRIALS_OR_STEPS\n"; return 1; }
    string mode=argv[1]; int n=atoi(argv[2]), k=atoi(argv[3]), budget=atoi(argv[4]);
    if(n<4 || n%2 || k<0 || k%2 || k>=n*n-4 || budget<=0) { cerr<<"Use an even square size >=4, an even black count, and a positive budget.\n"; return 1; }
    if(mode=="random") return random_experiment(argc-1,argv+1);
    if(mode=="anneal") return anneal_experiment(argc-1,argv+1);
    cerr<<"Unknown mode.\n"; return 1;
}

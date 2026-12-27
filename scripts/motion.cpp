// Gymos exercise studio. Units are metres. X forward, Y across, Z up.
#include <cmath>
#include <algorithm>
#include <vector>
#include <cstdio>
#include <cstdlib>
#include <string>
using namespace std;
constexpr double pi=3.14159265359;
double rad(double a){return a*pi/180;}
double ease(double x){return .5-.5*cos(pi*clamp(x,0.,1.));}
struct V{
 double x=0,y=0,z=0;
 V operator+(V b)const{return {x+b.x,y+b.y,z+b.z};}
 V operator-(V b)const{return {x-b.x,y-b.y,z-b.z};}
 V operator-()const{return {-x,-y,-z};}
 V operator*(double f)const{return {x*f,y*f,z*f};}
 double dot(V b)const{return x*b.x+y*b.y+z*b.z;}
 V cross(V b)const{return {y*b.z-z*b.y,z*b.x-x*b.z,x*b.y-y*b.x};}
 double len()const{return sqrt(dot(*this));}
 V unit()const{return *this*(1./max(len(),1e-9));}
 V perp(V n)const{return (*this-n*dot(n)).unit();}
};
const V X{1,0,0},Y{0,1,0},Z{0,0,1};
V dir(double d){return X*cos(rad(d))+Z*sin(rad(d));}
V mix(V a,V b,double u){return a+(b-a)*u;}
V joint(V a,V b,double l1,double l2,V hint){
 V d=b-a, n=d.unit();double t=(d.dot(d)+l1*l1-l2*l2)/max(2*d.len(),.0001);
 return a+n*t+hint.perp(n)*sqrt(max(0.,l1*l1-t*t));
}
const V clay{187,195,202}, light{207,214,219}, warm{233,70,68}, deepRed{185,48,51},
 graphite{57,67,78}, pad{47,57,67}, dark{33,39,46}, plate{68,79,92}, steel{123,136,150}, metal{161,171,181}, chrome{201,213,225}, sole{228,233,235};
struct Vertex{V p,n;};
struct Triangle{Vertex a,b,c;V color;};
struct Shadow{V center;double w,d,alpha;};
vector<Triangle> triangles;
vector<Shadow> shadows;
int id;
V center,eye,R,U,T,F,H,S;
double scale,span;
int W=1152,HH=640;
void camera(V focus,double yaw,double pitch,double height){
 center=focus;span=height;scale=HH/height;
 eye={cos(rad(yaw))*cos(rad(pitch)),sin(rad(yaw))*cos(rad(pitch)),sin(rad(pitch))};
 R=Z.cross(eye).unit()*-1;U=R.cross(eye);
}
void tri(Vertex a,Vertex b,Vertex c,V col){triangles.push_back({a,b,c,col});}
void face(V a,V b,V c,V d,V col){
 V n=(b-a).cross(c-a).unit(); if(n.dot(eye)<0)n=-n;
 tri({a,n},{b,n},{c,n},col);tri({a,n},{c,n},{d,n},col);
}
void box(V c,V axis,V side,double l,double w,double d,V col){
 V a=axis.unit()*(l*.5),b=side.perp(axis.unit())*(w*.5),k=axis.unit().cross(b.unit())*(d*.5);
 for(double s:{-1.,1.}){
  V p=c+a*s;face(p-b-k,p+b-k,p+b+k,p-b+k,col);
  p=c+b*s;face(p-a-k,p+a-k,p+a+k,p-a+k,col);
  p=c+k*s;face(p-a-b,p+a-b,p+a+b,p-a+b,col);
 }
}
void bar(V a,V b,double width,V col,V side=Y,double depth=0){
 if(fabs(side.dot((b-a).unit()))>.999)side=X;
 box((a+b)*.5,b-a,side,(b-a).len(),width,depth?depth:width,col);
}
struct Ring{double t,w,h,c=0,s=0;};
// Smooth elliptical anatomical cross sections. t is distance along the local axis.
void loft(V base,V axis,V side,vector<Ring> rings,V col,int N=24){
 V z=axis.unit(),x=side.perp(z);if(x.len()<.1)x=X.perp(z);
 V y=z.cross(x);
 vector<Vertex> v(rings.size()*N);
 for(int j=0;j<N;j++){
  double a=2*pi*j/N,ca=cos(a),sa=sin(a);
  auto point=[&](Ring r){return base+z*r.t+x*(ca*r.w+r.s)+y*(sa*r.h+r.c);};
  for(int i=0;i<rings.size();i++){
   Ring q=rings[i];auto p=point(q);
   V along=point(rings[min((int)rings.size()-1,i+1)])-point(rings[max(0,i-1)]);
   V normal=(x*(-sa*max(.0001,q.w))+y*(ca*max(.0001,q.h))).cross(along).unit();
   if(i==0&&q.w<.0001)normal=-z;
   if(i==rings.size()-1&&q.w<.0001)normal=z;
   v[i*N+j]={p,normal};
  }
 }
 for(int i=N;i<v.size();i++){
  int b=i+1-(i%N==N-1?N:0);
  tri(v[i-N],v[b-N],v[b],col);tri(v[i-N],v[b],v[i],col);
 }
}
void oval(V p,V axis,V side,double len,double w,double d,V color){
 vector<Ring> r;for(int i=0;i<=14;i++){double a=pi*i/14;r.push_back({-len*cos(a),w*sin(a),d*sin(a)});}
 loft(p,axis,side,r,color);
}
void muscle(V a,V b,double w,double d,V color,V side=Y){oval((a+b)*.5,b-a,side,(b-a).len()*.5,w,d,color);}
void ball(V p,double r,V color){oval(p,Z,Y,r,r,r,color);}
void cyl(V a,V b,double r,V color,int n=24){
 V z=(b-a).unit(),x=(abs(z.y)>.95?X:Y).perp(z),y=z.cross(x);
 auto normal=[&](int i){return x*cos(2*pi*i/n)+y*sin(2*pi*i/n);};
 for(int i=0;i<n;i++){
  V u=normal(i),v=normal(i+1),s=u*r,t=v*r;
  tri({a+s,u},{a+t,v},{b+t,v},color);tri({a+s,u},{b+t,v},{b+s,u},color);
  tri({a,-z},{a+s,-z},{a+t,-z},color);tri({b,z},{b+s,z},{b+t,z},color);
 }
}
void weight(V c,V axis,double r,double thickness){
 V h=axis.unit()*(thickness*.5),s=axis.unit()*.006;
 cyl(c-h,c+h,r,graphite,36);cyl(c-h+s,c+h-s,r*1.01,plate,36);
 for(double sign:{-1.,1.}){
  V m=c+h*sign;
  cyl(m,m+s*sign,r*.83,dark,36);cyl(m+s*sign,m+s*(1.5*sign),r*.72,plate,36);
  cyl(m+s*(1.5*sign),m+s*(2*sign),r*.29,metal);
 }
}
void dumbbell(V p,V axis,double r=.083){
 axis=axis.unit();cyl(p-axis*.153,p+axis*.153,.016,chrome);
 for(double side:{-1.,1.})weight(p+axis*(side*.114),axis,r,.064);
}
void floorShadow(V p,double w,double d,double alpha){p.z=0;shadows.push_back({p,w,d,alpha});}
void footbar(V p,double width){
 bar(p-Y*width,p+Y*width,.057,steel);
 for(double s:{-1.,1.}){
  V c=p+Y*(s*(width-.03));box(c,X,Y,.094,.071,.074,graphite);
  floorShadow(c,.13,.09,.29);
 }
 floorShadow(p,.14,width*1.2,.16);
}
void cameraSetup(int i){
 switch(i){
  case 8:camera({},35,15,2);break;
  case 9:camera({},57,9,2);break;
  case 10:camera({},118,9,2);break;
  case 11:camera({},127,14,2);break;
  case 12:camera({},58,23,2);break;
  case 13:camera({},115,16,2);break;
  case 14:camera({},147,9,2);break;
  case 15:camera({},99,13,2);break;
  case 16:camera({},66,9,2);break;
  case 0:camera({.02,0,1.21},139,7,2.65);break;
  case 1:camera({-.13,0,.88},27,9,1.92);break;
  case 2:camera({0,0,.935},23,7,2.04);break;
  case 3:camera({-.12,0,.88},24,12,1.88);break;
  case 4:camera({-.01,0,.92},57,10,1.88);break;
  case 5:camera({-.09,0,1.04},112,21,2.26);break;
  case 6:camera({-.10,0,.96},48,12,2.14);break;
  case 7:camera({0,0,.985},62,8,2.10);break;
 }
}
// Spine, rib cage, pelvis and individual muscle bellies.
void torso(V hip,double angle){
 H=hip;T=dir(angle);F=dir(angle-90);S=H+T*.544;
 auto p=[](double t,double y=0,double f=0){return H+T*t+Y*y+F*f;};
 loft(H,T,-Y,{{-.07,.10,.079},{.015,.145,.102},{.106,.143,.105},{.17,.133,.101},{.24,.145,.104},{.30,.163,.114},{.395,.187,.127},{.47,.194,.124},{.535,.18,.091},{.575,.115,.073},{.603,.062,.054},{.64,0,0}},clay);
 oval(p(.007,0,-.004),T,Y,.128,.159,.129,graphite);
 loft(H,T,-Y,{{.02,.155,.119,-.013},{.064,.159,.119,-.008},{.09,.15,.114},{.105,.146,.11},{.106,.001,.001}},graphite);
 cyl(p(.59),p(.714,0,.018),.061,clay);
 for(int s:{-1,1}){
  V side=Y*s;
  muscle(p(.63,.037*s,-.023),p(.51,.218*s,-.012),.051,.053,clay,side+Z*.4);
  muscle(p(.59,.025*s,-.046),p(.28,.087*s,-.082),.066,.033,clay);
  muscle(p(.505,.14*s,-.063),p(.353,.087*s,-.11),.066,.023,clay);
  muscle(p(.478,.154*s,-.061),p(.152,.09*s,-.067),.067,.043,(id==0||id==11||id==14)?warm:clay);
  muscle(p(.46,.114*s,-.091),p(.214,.04*s,-.096),.052,.031,(id==0||id==11||id==14)?warm:clay);
  V pec=(id==1||id==3||id==8)?warm:clay;
  loft(p(.452,.083*s,.084),T+side*.09,-Y,{
    {-.076,0,0,.013},{-.066,.059,.023,.014},{-.047,.083,.039,.011},
    {-.004,.085,.049,.007},{.04,.087,.048},{.077,.066,.029,-.01},{.089,0,0,-.01}},pec);
  muscle(p(.483,.012*s,.107),p(.511,.19*s,.057),.027,.026,pec,F);
  muscle(p(.163,.10*s,.038),p(.366,.136*s,.066),.039,.026,(id==5||id==12)?deepRed:clay);
  for(int j=0;j<4;j++)
   oval(p(.136+j*.068,s*.039,.091+.007*j),T,Y,.042,.037,.016,(id==5||id==12)?warm:clay);
 }
 // Profile with a tapered jaw, a brow, nose bridge and small ears.
 V n=id==5?-X:dir(id==6?108:min(angle,angle>105?angle-8:angle));
 V f={n.z,0,-n.x};
 V h=id==5?S-X*.183+Z*.005:p(.725,0,id==6?.058:.02);
 if(id==5)muscle(S,h,.064,.062,clay);
 loft(h,n,-Y,{{-.105,0,0,.046},{-.097,.035,.04,.043},{-.079,.061,.066,.023},{-.04,.079,.086,.008},{-.004,.084,.097,-.002},{.027,.085,.099,-.006},{.065,.079,.089,-.012},{.091,.059,.071,-.012},{.109,.036,.041,-.012},{.115,0,0,-.012}},light);
 muscle(h+f*.084+n*.022,h+f*.104-n*.038,.013,.013,light);
 for(int s:{-1,1})oval(h+Y*(s*.081)-n*.018-f*.015,n,Y,.025,.009,.016,clay);
}
void arm(int s,V elbow,V hand,V grip,bool weighted=true,double radius=.081){
 V a=S+Y*(s*.196),b=elbow,c=hand;
 V u=(b-a).unit(),v=(c-b).unit(),out=Y*s;
 V bend=id==4?X:(v-u*u.dot(v)).unit();
 if(bend.len()<.7)bend=F.perp(u);
 V bicep=id==4?warm:clay;
 muscle(a-u*.051,b+u*.038,.061,.063,clay,out);
 muscle(a+u*.047+bend*.018+out*.01,b-u*.022+bend*.02+out*.008,.052,.052,bicep,bend);
 muscle(a+u*.036-bend*.023,b+u*.009-bend*.017,.053,.054,id==15?warm:clay,bend);
 ball(b,.046,clay);
 V cap=id==2?warm:clay;
 oval(a+u*.036,u,F,.106,.079,.08,cap);
 V wrist=c-v*.065;
 double l=(wrist-b).len();
 loft(b,v,abs(v.y)>.95?X:Y,{{-.038,0,0},{-.008,.044,.042},{l*.24,.056,.052},{l*.51,.046,.045},{l*.84,.032,.033},{l,.029,.029},{l+.035,.027,.026},{l+.047,0,0}},clay);
 muscle(b+v*.018+bend*.015,wrist+bend*.008,.041,.034,clay,bend);
 grip=grip.unit();
 muscle(wrist-v*.014,c+v*.032,.041,.033,clay,grip);
 oval(c,grip,v,.05,.04,.039,light);
 if(weighted)dumbbell(c,grip,radius);
 for(int j=0;j<4;j++)oval(c+grip*((j-1.5)*.019)+v*.02,grip,v,.011,.024,.033,clay);
}
void shoe(V a,double angle){
 V f=dir(angle),u=dir(angle+90);
 auto p=[&](double t,double z){return a+f*t+u*z;};
 loft(a,f,Y,{{-.075,0,0,-.032},{-.067,.042,.048,-.022},{-.028,.049,.052,-.02},{.033,.051,.044,-.023},{.09,.055,.038,-.042},{.158,.052,.03,-.049},{.189,.036,.022,-.05},{.196,0,0,-.055}},graphite);
 loft(a,f,Y,{{-.077,0,0,-.077},{-.063,.048,.014,-.079},{.02,.055,.015,-.081},{.106,.058,.014,-.081},{.164,.051,.013,-.077},{.19,.03,.009,-.068},{.196,0,0,-.067}},sole);
 for(int i=0;i<3;i++){V x=p(.043+i*.015,.014-i*.005);cyl(x-Y*.028,x+Y*.028,.0035,metal);}
}
void leg(int s,V knee,V ankle,double shoeAngle,V forward=X){
 V a=H+Y*(s*.098),b=knee,c=ankle;
 V u=(b-a).unit(),v=(c-b).unit();
 V f=forward.perp(u);if(f.len()<.5)f=Z.perp(u);
 V side=u.cross(f).unit();if(side.dot(Y)*s<0)side=-side;
 double l=(b-a).len();
 V quad=(id==6||id==7||id==9)?warm:clay;
 muscle(a-u*.04,b+u*.041,.087,.094,clay,side);
 for(double j:{-1.,1.})muscle(a+u*.068+f*.013+side*(j*.047),b-u*(j>0?.04:.014)+f*.021+side*(j*.031),.054,.074,quad,side);
 muscle(a+u*.069+f*.047,b-u*.034+f*.034,.052,.064,quad,side);
 loft(a,u,side,{{-.073,.069,.067},{-.032,.093,.099},{.045,.099,.115},{l*.31,.103,.123},{l*.42,.101,.12},{l*.43,.101,.12},{l*.435,.074,.074}},graphite);
 if(id==10)muscle(a+u*.095-f*.047,b-u*.06-f*.039,.067,.071,warm,side);
 if(id==13)oval(a-F*.062,T,Y,.107,.078,.101,warm);
 ball(b,.062,clay);
 oval(b+f*.038,v,side,.055,.041,.034,light);
 double d=(c-b).len();
 V shin=(Y.cross(v)*-1).unit();
 loft(b,v,Y,{{-.032,0,0},{0,.054,.056},{d*.22,.064,.072,-.008},{d*.35,.061,.074,-.017},{d*.58,.046,.055,-.016},{d*.83,.03,.037,-.006},{d,.034,.038},{d+.047,0,0}},clay);
 muscle(b+v*.055-shin*.025,b+v*(d*.68)-shin*.024,.052,.061,clay);
 cyl(c-v*.111,c,.035,light);
 if(id==16)muscle(b+v*.04-shin*.048,b+v*(d*.65)-shin*.03,.057,.056,warm);
 shoe(c,shoeAngle);
}
void bench(V origin,double angle,double len){
 V back=dir(angle),n=dir(angle-90);
 V base=origin-back*.07-n*.112,top=base+back*len;
 box((base+top)*.5,back,Y,len,.293,.085,pad);
 for(int s:{-1,1})bar(base+Y*(s*.146)+n*.017,top+Y*(s*.146)+n*.017,.008,steel,n);
 bar(base-n*.068,top-n*.068,.065,steel);
 V front=base+X*.202;
 bar(base,front+X*.081,.29,pad,Y,.08);
 V a=top*.76+base*.24;a.z=.038;
 V b=front+X*.002;b.z=.038;
 bar(a,b,.075,steel);footbar(a,.27);footbar(b,.255);
 bar(a,base+back*(len*.68)-n*.052,.054,metal);
 bar(b,base+X*.147,.063,steel);
 bar(base-Z*.09,a,.05,steel);
 cyl(base-Y*.06-n*.055,base+Y*.06-n*.055,.045,graphite);
 for(int s:{-1,1})cyl(base-n*.056,base+Y*(s*.068)-n*.056,.019,chrome);
 floorShadow(mix(a,b,.5),.65,.31,.13);
}
void seated(double q){
 double angle=id==8?165:id==4?120:150;
 V h={0,0,id==4?.56:.528};
 torso(h,angle);
 bench(h,angle,.93);
 for(int s:{-1,1}){
  V out=Y*s;
  V a=H+out*.098,k={.424,s*.179,.52},ankle={.54,s*.196,.095};
  leg(s,k,ankle,0,Z);
  floorShadow(ankle+X*.058,.197,.084,.32);
  V sh=S+out*.196;
  if(id==1||id==8){
   // Dumbbells converge above the upper chest as both elbows extend.
   double a=rad(-19+111*q);
   V e=sh+(out*.814+X*.581)*(.317*cos(a))+Z*(.317*sin(a));
   V hand=e+Z*.342-out*(.018*q)-X*(.035*(1-q));
   arm(s,e,hand,out+X*.35,true,.099);
  }else if(id==3){
   double theta=-9+86*q;
   auto vector=[&](double a){return (out*.953+X*.303)*cos(rad(a))+Z*sin(rad(a));};
   V e=sh+vector(theta)*.317;
   V hand=e+vector(theta+26)*.343;
   hand=hand-out*(.06*q);
   arm(s,e,hand,X-out*(.21*(1-q)),true,.085);
  }else{
   V e=sh+dir(-91+6*q)*.313+out*.061;
   V v=dir(-79+132*q);
   V hand=e+v*.343+out*.018;
   arm(s,e,hand,dir(11+132*q),true,.078);
  }
 }
}
void raisePose(double q){
 torso({0,0,.966},87);
 for(int s:{-1,1}){
  V out=Y*s;
  V ankle={.005,s*.191,.095};
  leg(s,{.037,s*.145,.518},ankle,0);
  floorShadow(ankle+X*.053,.197,.081,.35);
  V sh=S+out*.196;
  double angle=rad(10+82*q);
  V side=out*.974+X*.226;
  V elbow=sh+(side*sin(angle)-Z*cos(angle))*.316;
  V wrist=elbow+((side*sin(angle-.11)-Z*cos(angle-.11))*.948+X*.236).unit()*.341;
  arm(s,elbow,wrist,X-out*(.1+.28*q),true,.073);
 }
 floorShadow({},.42,.33,.16);
}
void pull(double q){
 // Independent knee carriage and counterweight move in opposite directions.
 V h={-.028,0,1.056+q*.476};torso(h,97);
 V platform={.017,0,H.z-.536};
 box(platform,X,Y,.414,.427,.076,pad);
 bar(platform-Z*.061,platform+X*.46-Z*.061,.075,steel);
 box(platform+X*.41-Z*.061,Z,Y,.19,.264,.132,plate);
 V mast={.53,0,0};
 bar(mast+Z*.043,mast+Z*2.29,.104,steel);
 for(int s:{-1,1}){
  V out=Y*s,p={.443,s*.358,.045},upper=p+Z*2.24;
  V grip={.032,s*.439,2.197};
  bar(p,upper,.077,steel);
  bar(upper,grip+Z*.018,.059,steel);
  bar(p,p-X*.814,.081,steel);floorShadow(p-X*.282,.66,.12,.18);
  bar(p+Z*.54,p-X*.26,.056,steel);
  box(p-X*.335+Z*.316,X,Y,.315,.17,.053,graphite);
  bar(p+Z*.194,p-X*.33+Z*.27,.042,metal);
  cyl(p+Z*1.3,p+Z*1.3-X*.371,.025,graphite);
  cyl(grip-out*.14+Z*.025,grip+out*.14-Z*.025,.026,dark);
  cyl({.39,s*.094,.07},{.39,s*.094,1.87},.014,chrome);
  V knee=h+out*.105+X*.037-Z*.441;
  leg(s,knee,knee-X*.409+Z*.081,-65,X);
  V elbow=joint(S+out*.196,grip,.315,.353,out*.85-X*.41-Z*.31);
  arm(s,elbow,grip,out,false);
 }
 for(int i=0;i<11;i++){
  double z=.135+i*.049+(i>6?(1-q)*.473:0.);
  box({.536,0,z},X,Y,.19,.367,.045,graphite);
 }
 bar({.53,-.354,.044},{.53,.354,.044},.089,steel);
 bar({.49,-.37,2.282},{.49,.37,2.282},.077,metal);
 floorShadow({.13,0,0},.76,.61,.135);
}
void dragon(double q){
 // Shoulders and hands stay planted. The hips, legs and trunk rotate together.
 double alpha=9+66*q;
 V support={-.57,0,.534};
 torso(support+dir(alpha)*.544,180+alpha);
 V benchCenter={-.255,0,.391};
 box(benchCenter,X,Y,1.36,.336,.088,pad);
 bar(benchCenter-X*.634-Z*.082,benchCenter+X*.64-Z*.082,.066,steel);
 for(int s:{-1,1}){
  V p=benchCenter+X*(s*.474);p.z=.037;
  footbar(p,.255);bar(p,p+Z*.288,.066,steel);
  V out=Y*s,grip={-.875,s*.198,.443};
  cyl(grip,grip-Z*.118,.021,plate);
  cyl(grip-out*.23,grip+out*.055,.019,graphite);
  V e=joint(S+out*.196,grip,.299,.317,Z+out*.56);
  arm(s,e,grip,out,false);
  V a=H+out*.098;
  V k=a+dir(alpha+2)*.44-out*.024;
  V ankle=k+dir(alpha-1)*.431-out*.021;
  leg(s,k,ankle,alpha+38,F);
 }
 floorShadow(benchCenter,.84,.315,.16);
}
void hack(double q){
 V up=dir(135),forward=dir(45),a={.63,0,.343};
 V h=a+up*(.837-.292*q)-forward*.218;
 torso(h,135);
 V base={.203,0,.051},top=base+up*2.38;
 V carriage=h-forward*.156;
 box(carriage+up*.266,up,Y,.863,.395,.104,pad);
 box(a-up*.134,forward,Y,.58,.764,.087,plate);
 for(int j=-5;j<=5;j++)bar(a-up*.087+forward*(j*.047)-Y*.356,a-up*.087+forward*(j*.047)+Y*.356,.008,steel,forward);
 for(double s:{-1.,1.}){
  V out=Y*s;
  V b=base+out*.319,t=top+out*.319;
  bar(b,t,.086,steel);cyl(b+forward*.048,t+forward*.048,.029,chrome);
  bar(b+X*.598,t+X*(t.z*.04)-Z*(t.z-.05),.082,steel);
  V rear=t;rear.z=.05;
  bar(rear,t,.068,steel);
  bar(rear+Z*.672,b+up*1.25,.049,metal);
  bar(rear,b,.07,steel);
  V sled=b+up*((h-b).dot(up)+.235);
  bar(sled-up*.204,sled+up*.236,.115,plate);
  bar(sled,carriage+up*.235,.087,steel);
  bar(sled-up*.153+forward*.038,sled+up*.153+forward*.038,.135,steel);
  bar(sled+forward*.06,carriage+out*.16+up*.235,.122,graphite);
  V peg=sled+forward*.073;
  cyl(peg,peg+out*.326,.029,chrome);
  for(int i=0;i<2;i++)weight(peg+out*(.124+i*.075),out,.203,.058);
  V sh=S+out*.196;
  bar(S+out*.182+up*.098-forward*.22,S+out*.182+up*.098+forward*.133,.088,pad);
  V grip=sh+out*.082+forward*.21+up*.032;
  bar(sh+up*.12+forward*.103,grip,.034,steel);
  cyl(grip-out*.072,grip+out*.072,.025,dark);
  arm(s,joint(sh,grip,.29,.31,forward*.35-up+out*.67),grip,out,false);
  V ankle=a+out*.182;
  V k=joint(H+out*.098,ankle,.441,.431,forward+out*.093);
  leg(s,k,ankle,45,forward);
  floorShadow(b-X*.46,1.22,.134,.2);
 }
 bar(top-Y*.36,top+Y*.36,.095,steel);
 bar(base+X*.596-Y*.36,base+X*.596+Y*.36,.1,steel);
 floorShadow({-.26,0,0},1.18,.446,.165);
}
void walk(double phase){
 // Alternating strides. Camera follows the pelvis, feet stay fixed through each loaded phase.
 double t=fmod(phase*2,1.),s=phase<.5?1:-1;
 double step=ease((t-.37)/.63),down=1-ease((t-.08)/.437)+ease((t-.691)/.309);
 double dist=.955;
 double hipX=(-.056+.112*ease(t)+.843*step);
 double maxZ=.095+sqrt(.873*.873-pow(.5*dist-hipX,2));
 V h={0,0,min(maxZ,.54+.421*(1-down))};
 torso(h,87-6*down);
 for(int i:{-1,1}){
  bool lead=i==s;
  V out=Y*i;
  double swing=lead?0:ease((t-.39)/.59);
  double toe=lead?ease((t-.625)/.375):1-ease((t-.46)/.36);
  double angle=-66*toe;
  double x=(lead?.5:-.5+swing*2)*dist-hipX;
  double height=(lead?0:.089*sin(swing*pi));
  V ankle={x+.182*(1-cos(rad(angle)))+.093*sin(rad(angle)),i*.139,.095*cos(rad(angle))-.182*sin(rad(angle))+height};
  V knee=joint(H+out*.098,ankle,.448,.435,X+Z*.075);
  leg(i,knee,ankle,angle,(knee-H-out*.098).unit().cross(Y));
  floorShadow({x+.07,i*.139,0},.187,.078,.31*(1-.8*height/.12));
  V sh=S+out*.196;
  double a=5*cos(2*pi*phase)*i;
  V e=sh+dir(-93+a)*.315+out*.076;
  arm(i,e,e+dir(-82+a)*.344+out*.03,X,true,.074);
 }
 floorShadow({},.67,.31,.112);
}
// The same seated press rig uses a 15-degree bench for the second program.
void standingLift(double q){
 bool squat=id==9;
 V hip=squat ? V{-.024-.207*q,0,.951-.478*q} : V{-.014-.305*q,0,.962-.132*q};
 torso(hip,squat?88-30*q:89-68*q);
 V load=S+F*.22-T*.114;
 if(squat)dumbbell(load,Z,.094);
 for(int s:{-1,1}){
  V out=Y*s,a=out*(squat?.213:.142)+Z*.095;
  V k=joint(hip+out*.098,a,.448,.435,X+out*(squat?.235:0));
  leg(s,k,a,0,(k-hip-out*.098).unit().cross(Y));
  floorShadow(a+X*.06,.201,.087,.33);
  V shoulder=S+out*.196;
  if(squat){
   V hand=load+out*.067+Z*.028;
   V e=joint(shoulder,hand,.309,.329,out*.27-Z+X*.19);
   arm(s,e,hand,X,false);
  }else{
   V hand=shoulder+Z*(-.652)+X*(.063-.046*q)+out*.016;
   V e=joint(shoulder,hand,.315,.342,-X);
   arm(s,e,hand,Y+X*(s*.36),true,.092);
  }
 }
 floorShadow(hip,.49,.31,.1);
}
void cableLift(double q){
 bool high=id==14;
 V hip={0,0,.539};
 torso(hip,high?98+5*q:83+16*q);
 V mast={high?.49:1.25,0,.04};
 V pulley=high?V{.12,0,1.969}:V{1.19,0,.805};
 bar(mast,mast+Z*(high?1.97:1.38),.081,steel);
 bar(mast,mast-X*(high?.8:1.52),.079,steel);
 footbar(mast,.305);footbar({-.26,0,.04},.282);
 bar({0,0,.04},{0,0,.39},.077,steel);
 box({high?.06:.02,0,.393},X,Y,high?.4:.5,.333,.078,pad);
 if(high)bar(mast+Z*1.935,pulley,.07,steel);
 cyl(pulley-Y*.042,pulley+Y*.042,.051,graphite);
 for(int s:{-1,1}){
  V out=Y*s;
  V ankle=high?V{.48,s*.153,.095}:V{.859,s*.156,.263};
  V knee=high?V{.433,s*.14,.514}:joint(hip+out*.098,ankle,.445,.452,Z);
  leg(s,knee,ankle,high?0:55,Z);
  if(high){
   cyl({.285,0,.632},{.285,s*.245,.632},.071,pad);
   floorShadow(ankle+X*.064,.19,.096,.3);
  }else{
   box(ankle+X*.116,dir(55),Y,.36,.189,.043,graphite);
   bar(ankle+X*.116,{.96,s*.156,.05},.067,steel);
  }
  V shoulder=S+out*.196;
  V hand=high?V{.053-.033*q,s*.402,1.682-.646*q}:V{.697-.52*q,s*.136,.835};
  V e=joint(shoulder,hand,.317,.346,high?out*.6-Z-X*.55:-X-Z*.51+out*.19);
  arm(s,e,hand,high?Y:Z,false);
  if(high){
   cyl({hand.x,0,hand.z},{hand.x,s*.355,hand.z},.016,chrome);
   cyl({hand.x,s*.355,hand.z},hand+out*.128-Z*.045,.021,dark);
  }else{
   cyl(hand-Z*.089,hand+Z*.089,.021,dark);
   for(double z:{-.089,.089})cyl(hand+Z*z,{hand.x+.093,0,hand.z},.011,metal);
  }
  V eyelet={hand.x+(high?0:.093),0,hand.z};
  cyl(eyelet,pulley,.006,graphite);
 }
 floorShadow({.33,0,0},.93,.41,.14);
}
void floorPress(double q){
 bool abs=id==12;
 V hip=abs?V{0,0,.134}:V{0,0,.538};
 torso(hip,abs?180-31*q:180);
 if(abs)box({-.115,0,.012},X,Y,1.93,.651,.024,pad);
 else bench(hip,180,.96);
 for(int s:{-1,1}){
  V out=Y*s,ankle={.55,s*.17,abs?.119:.095};
  V knee=joint(hip+out*.098,ankle,.449,.435,Z);
  leg(s,knee,ankle,0,Z);
  floorShadow(ankle+X*.068,.201,.082,.27);
  V shoulder=S+out*.196;
  if(abs){
   V hand=S+F*.182-out*.107-T*.12;
   arm(s,joint(shoulder,hand,.29,.31,X+out*.15),hand,Y,false);
  }else{
   V e=shoulder+dir(102)*.314;
   V hand=e+dir(101+93*q)*.338;
   arm(s,e,hand,X,true,.071);
  }
 }
 floorShadow(hip,.64,.38,.15);
}
void hipDrive(double q){
 V support={-.445,0,.47};
 double angle=151+29*q;
 V hip=support-dir(angle)*.544;
 torso(hip,angle);
 box({-.49,0,.318},X,Y,.39,.485,.081,pad);
 bar({-.49,0,.04},{-.49,0,.31},.08,steel);
 bar({-.65,0,.04},{.712,0,.04},.073,steel);
 footbar({-.65,0,.04},.431);footbar({.71,0,.04},.42);
 box({.59,0,.067},X,Y,.48,.65,.042,graphite);
 V belt=hip+F*.189+T*.015;
 cyl(belt-Y*.39,belt+Y*.39,.069,graphite);
 for(int s:{-1,1}){
  V out=Y*s,ankle={.556,s*.175,.182};
  V knee=joint(hip+out*.098,ankle,.444,.437,Z);
  leg(s,knee,ankle,0,Z);
  V pivot={.848,s*.358,.19};
  bar(pivot,pivot-Z*.164,.072,steel);
  bar(pivot,belt+out*.358,.049,metal);
  weight(belt+out*.448,out,.17,.064);
  V hand=belt+out*.189+Z*.052;
  arm(s,joint(S+out*.196,hand,.312,.341,out*.31-Z),hand,Y,false);
 }
 floorShadow({},.96,.46,.18);
}
void treadmill(double phase){
 double t=phase*2*pi;
 torso({0,0,.96-.026*cos(2*t)},86);
 box({0,0,.031},X,Y,1.72,.66,.057,graphite);
 for(int s:{-1,1}){
  V out=Y*s;
  double a=t+(s<0?pi:0),swing=max(0.,-sin(a));
  V ankle={.278*cos(a),s*.103,.155+.108*swing};
  V knee=joint(H+out*.098,ankle,.448,.435,X);
  leg(s,knee,ankle,-22*swing);
  V elbow=S+out*.221+dir(-104-23*cos(a))*.317;
  arm(s,elbow,elbow+dir(-62-31*cos(a))*.342,X,false);
  bar({.711,s*.342,.044},{.63,s*.342,1.246},.047,steel);
  bar({.65,s*.342,1.09},{.281,s*.342,1.09},.045,graphite);
 }
 box({.605,0,1.24},dir(42),Y,.225,.784,.065,pad);
 box({.58,0,1.269},dir(42),Y,.164,.36,.012,metal);
 floorShadow({},1.02,.405,.22);
}

void pose(double t){
 triangles.clear();shadows.clear();
 double q=t<.445?ease(t/.445):1-ease((t-.445)/.555);
 if(id==0)pull(q);if(id==1||id==3||id==4)seated(q);if(id==2)raisePose(q);if(id==5)dragon(q);if(id==6)hack(1-q);if(id==7)walk(t);
 switch(id){
  case 8:seated(q);break;
  case 9:case 10:standingLift(q);break;
  case 11:case 14:cableLift(q);break;
  case 12:case 15:floorPress(q);break;
  case 13:hipDrive(q);break;
  case 16:treadmill(t);break;
 }
}
struct Pixel{float depth=-100;unsigned char r=244,g=245,b=245;};
vector<Pixel> pixels;
V lightDir,halfVec;
V project(V p){p=p-center;return {W*.5+scale*p.dot(R),HH*.5-scale*p.dot(U),p.dot(eye)};}
double sat(double x){return clamp(x,0.,1.);}
V shade(V n,V col){
 double d=n.dot(lightDir);
 double rim=pow(1-sat(n.dot(eye)),3);
 double k=.59+.43*sat(.18+.82*d)+.08*n.z+.09*sat(-n.dot(R))+.14*rim;
 double shine=pow(sat(n.dot(halfVec)),19)*19+rim*14;
 return col*k+V{shine,shine,shine} + V{3,4,6}*(1-k);
}
unsigned char channel(double x){return (unsigned char)clamp(x+.5,0.,255.);}
void raster(Triangle& tr){
 V a=project(tr.a.p),b=project(tr.b.p),c=project(tr.c.p),ab=b-a,ac=c-a;
 double area=ab.x*ac.y-ac.x*ab.y;
 if(fabs(area)<1e-7)return;
 int left=max(0,(int)floor(min({a.x,b.x,c.x}))),right=min(W-1,(int)ceil(max({a.x,b.x,c.x})));
 int top=max(0,(int)floor(min({a.y,b.y,c.y}))),bottom=min(HH-1,(int)ceil(max({a.y,b.y,c.y})));
 if(top>bottom||left>right)return;
 V r=shade(tr.a.n,tr.color),g=shade(tr.b.n,tr.color)-r,k=shade(tr.c.n,tr.color)-r;
 double ux=ac.y/area,uy=-ac.x/area,vx=-ab.y/area,vy=ab.x/area;
 for(int j=top;j<=bottom;j++){
  double u=(left-a.x)*ux+(j-a.y)*uy,v=(left-a.x)*vx+(j-a.y)*vy;
  for(int i=left;i<=right;i++,u+=ux,v+=vx){
   if(u<0||v<0||u+v>1.0000001)continue;
   auto& q=pixels[j*W+i];double depth=a.z+ab.z*u+ac.z*v;
   if(depth<q.depth)continue;
   q.depth=depth;V col=r+g*u+k*v;q.r=channel(col.x);q.g=channel(col.y);q.b=channel(col.z);
  }
 }
}
void draw(){
 pixels.assign(W*HH,{});
 lightDir=(Z*.87-R*.73+eye*.64).unit();halfVec=(lightDir+eye).unit();
 for(auto& sh:shadows){
  V p=project(sh.center);
  double rx=scale*hypot(sh.w*R.x,sh.d*R.y);
  double ry=scale*hypot(sh.w*U.x,sh.d*U.y);
  double a=-(R.x*sh.w*U.x*sh.w+R.y*sh.d*U.y*sh.d)*scale*scale/(rx*ry);
  for(int j=max(0,int(p.y-2.4*ry));j<min((double)HH,p.y+2.4*ry);j++)for(int i=max(0,int(p.x-2.4*rx));i<min((double)W,p.x+2.4*rx);i++){
   double x=(i-p.x)/rx,y=(j-p.y)/ry;
   double f=exp(-1.72*(x*x+y*y-2*x*y*a)/(1-a*a))*sh.alpha;
   auto& pix=pixels[j*W+i];pix.r=channel(pix.r*(1-f));pix.g=channel(pix.g*(1-.96*f));pix.b=channel(pix.b*(1-.89*f));
  }
 }
 for(auto& t:triangles)raster(t);
 // Symmetric depth samples darken contact areas without outlining silhouettes.
 vector<unsigned char> out(W*HH*3);
 int offsets[16];
 for(int i=0;i<16;i++){
  double theta=2.4*i,rad=scale*(.006+.0045*i);
  offsets[i]=round(cos(theta)*rad)+round(sin(theta)*rad)*W;
 }
 for(int k=0;k<W*HH;k++){
  auto& q=pixels[k];double ao=0;
  if(q.depth>-50&&k>W*scale*.08&&k<W*(HH-scale*.08)){
   for(int o:offsets){
    double a=pixels[k+o].depth-q.depth,b=pixels[k-o].depth-q.depth;
    if(max(a,b)>.002&&min(a,b)>-.24)ao+=sat((a+b-.002)*32)*sat(1-max(a,b)*3.6);
   }
  }
  double f=1.-.038*ao;
  out[k*3]=channel(q.r*f);out[k*3+1]=channel(q.g*f);out[k*3+2]=channel(q.b*f);
 }
 fwrite(out.data(),1,out.size(),stdout);
}
int main(int argc,char**argv){
 if(argc<3)return 1;
 id=atoi(argv[1]);int count=atoi(argv[2]);
 if(argc>3){HH=atoi(argv[3]);W=HH*9/5;}
 cameraSetup(id);
 // Fit one orthographic camera to the complete range, so scale never changes mid-rep.
 double lo=HH,hi=0,le=W,ri=0;
 for(int frame=0;frame<48;frame++){
  pose(frame/48.);
  for(auto& t:triangles){
   V p=project(t.a.p);lo=min(lo,p.y);hi=max(hi,p.y);le=min(le,p.x);ri=max(ri,p.x);
  }
 }
 center=center+R*((le+ri-W)/2/scale)-U*((lo+hi-HH)/2/scale);
 scale*=min(.896*HH/(hi-lo),.89*W/(ri-le));
 double xmin=W,xmax=0,ymin=HH,ymax=0;
 for(int i=0;i<count;i++){
  pose(argc>4?atof(argv[4]):i/double(count));
  for(auto& t:triangles){V a=project(t.a.p);xmin=min(xmin,a.x);xmax=max(xmax,a.x);ymin=min(ymin,a.y);ymax=max(ymax,a.y);}
  draw();
 }
 fprintf(stderr,"%d bounds %.0f %.0f .. %.0f %.0f of %d x %d\n",id,xmin,ymin,xmax,ymax,W,HH);
}
